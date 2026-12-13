import { createHash } from 'node:crypto';
import { lstat, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { checkComposeSource } from './compose-source.mjs';
import { discardFailedStarts, runDocker } from './parts.mjs';
import { redactSecrets, safeLabel } from './leaks.mjs';
import { maskLoginValues } from './login-values.mjs';

const projectLabel = 'com.docker.compose.project';
const serviceLabel = 'com.docker.compose.service';
const runLabel = 'local.break-it.run';
const localDaemonError = 'Docker is not installed or not running';
const namePattern = /^[a-z][a-z0-9-]{0,31}$/;
const resourcePattern = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;
const fullIdPattern = /^[0-9a-f]{64}$/;
const idPattern = /^(?:[0-9a-f]{12}|[0-9a-f]{64})$/;
const upFlags = ['up', '-d', '--pull', 'never', '--no-build'];
const serviceKeys = new Set(`image build command entrypoint environment env_file depends_on ports expose
  networks volumes configs secrets restart healthcheck labels user working_dir read_only stop_signal
  stop_grace_period init tty stdin_open hostname domainname mem_limit mem_reservation cpus cpu_shares
  pids_limit shm_size tmpfs pull_policy platform profiles scale privileged pid network_mode`.split(/\s+/));

const digest = contents => createHash('sha256').update(contents).digest('hex');
const lines = output => output.trim().split(/\s+/).filter(Boolean);
const entries = object => Object.entries(object ?? {});
const socketMount = /(?:^|[\\/])(?:docker\.sock|docker_engine)(?:[\\/]|$)/i;

function refuse(reason) { throw new Error(`Refused: ${reason}`); }

function parseJson(stdout) {
  try { return JSON.parse(stdout); }
  catch { refuse('Docker did not return valid JSON. Its output was hidden.'); }
}

function dockerEnvironment() {
  const keys = new Set(['path', 'home', 'userprofile', 'systemroot', 'systemdrive', 'temp', 'tmp', 'tmpdir']);
  return {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.has(key.toLowerCase()))),
    COMPOSE_DISABLE_ENV_FILE: '1',
  };
}

async function localEndpoint() {
  if (process.platform === 'win32') return 'npipe:////./pipe/docker_engine';
  const candidates = ['/var/run/docker.sock'];
  if (process.platform === 'darwin') candidates.unshift(path.join(homedir(), '.docker', 'run', 'docker.sock'));
  if (process.platform === 'linux' && process.getuid) candidates.unshift(`/run/user/${process.getuid()}/docker.sock`);
  for (const socket of candidates) {
    if (await stat(socket).then(info => info.isSocket(), () => false)) return `unix://${socket}`;
  }
  return 'unix:///var/run/docker.sock';
}

function docker(context, endpoint) {
  return (args, failure, options = {}) => runDocker(['--host', endpoint, ...args], {
    cwd: context.dir, env: dockerEnvironment(), ...options,
  }).catch(error => {
    const details = error.stderr ?? '';
    if (error.code === 'ENOENT' || /cannot connect to the docker daemon|failed to connect to the docker api|error during connect|is the docker daemon running/i.test(details)) {
      refuse(localDaemonError);
    }
    if (/no such image|image .+ not found|pull access denied/i.test(details)) {
      refuse('images must already exist on this computer; break-it never downloads or builds them — ask the owner');
    }
    refuse(failure);
  });
}

async function engineId(command) {
  const id = (await command(['info', '--format', '{{.ID}}'], localDaemonError)).trim();
  if (!/^[a-zA-Z0-9:-]{12,128}$/.test(id)) refuse(localDaemonError);
  return id;
}

async function insideCopy(copy, input, kind, reason) {
  if (typeof input !== 'string' || input.length === 0 || input.includes('$')) refuse(reason);
  const file = await realpath(path.resolve(copy, input)).catch(() => refuse(reason));
  const relative = path.relative(copy, file);
  // Compose reads the normalized manifest again at mutation time. Dollar signs
  // in a host path could be interpolated as a different path on that read.
  if (file.includes('$') || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) refuse(reason);
  const info = await lstat(file).catch(() => refuse(reason));
  if (!info.isFile() && !(kind === 'bind' && info.isDirectory())) refuse(reason);
  return file;
}

async function verifySavedPaths(copy, manifest) {
  const paths = [];
  for (const service of Object.values(manifest.services)) {
    for (const mount of service.volumes ?? []) if (mount.type === 'bind') paths.push([mount.source, 'bind']);
    for (const env of service.env_file ?? []) paths.push([env.path, 'file']);
  }
  for (const kind of ['configs', 'secrets']) {
    for (const value of Object.values(manifest[kind] ?? {})) paths.push([value.file, 'file']);
  }
  for (const [file, kind] of paths) {
    const reason = 'a Compose host file or mount moved outside its verified path.';
    if (await insideCopy(copy, file, kind, reason) !== file) refuse(reason);
  }
}

async function verifyMounts(copy, service) {
  for (const mount of service.volumes ?? []) {
    if (socketMount.test(mount.source ?? '') || socketMount.test(mount.target ?? '')) refuse('Docker socket mounts are not allowed.');
    if (mount.type === 'bind') {
      if (mount.bind?.propagation && mount.bind.propagation !== 'rprivate') refuse('bind mount propagation must stay private.');
      mount.source = await insideCopy(copy, mount.source, 'bind', 'bind mount source is outside the copy or cannot be verified.');
      mount.bind = { ...mount.bind, create_host_path: false };
    } else if (!['volume', 'tmpfs'].includes(mount.type)) refuse('unsupported Compose mount type.');
  }
  for (const item of service.env_file ?? []) {
    const file = typeof item === 'string' ? item : item.path;
    const resolved = await insideCopy(copy, file, 'file', 'service environment file is outside the copy or cannot be verified.');
    // Normalize paths before the immutable manifest is used for Compose actions.
    if (typeof item === 'object') item.path = resolved;
    else refuse('Docker did not normalize a service environment file.');
  }
}

function labelObject(raw) {
  if (raw !== undefined && (!raw || typeof raw !== 'object' || Array.isArray(raw))) refuse('Docker did not normalize Compose labels.');
  return raw ?? {};
}

function serviceNames(args) {
  const names = new Set();
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i + 1];
    if (args[i] !== '--service' || !namePattern.test(name ?? '') || name === 'all' || names.has(name)) {
      refuse('use --service <name> once per selected Compose service.');
    }
    names.add(name);
  }
  return [...names];
}

// Save only the selected, normalized model. A dependency omitted from up
// must stay absent on later recreate and down operations too.
function selectServices(config, names) {
  const used = { networks: new Set(), volumes: new Set(), configs: new Set(), secrets: new Set() };
  config.services = Object.fromEntries(names.map(name => {
    if (!Object.hasOwn(config.services ?? {}, name)) refuse('unknown Compose service.');
    const service = config.services[name];
    delete service.depends_on;
    const networks = Object.keys(service.networks ?? {});
    if (!networks.length) {
      // Keep the implicit default network under the same label and collision
      // checks even if the normalized service omits its network declaration.
      config.networks ??= {};
      config.networks.default ??= { name: `${config.name}_default` };
      networks.push('default');
    }
    for (const network of networks) used.networks.add(network);
    for (const mount of service.volumes ?? []) {
      if (mount.type === 'volume' && mount.source) used.volumes.add(mount.source);
    }
    for (const kind of ['configs', 'secrets']) {
      for (const item of service[kind] ?? []) used[kind].add(typeof item === 'string' ? item : item.source);
    }
    return [name, service];
  }));
  for (const [kind, keys] of entries(used)) {
    for (const key of keys) {
      if (!Object.hasOwn(config[kind] ?? {}, key)) refuse('could not verify a selected Compose resource.');
    }
    if (config[kind]) config[kind] = Object.fromEntries(entries(config[kind]).filter(([key]) => keys.has(key)));
  }
}

async function verifiedConfig(context, config, project) {
  const services = entries(config?.services);
  discardFailedStarts(context, Object.keys(config?.services ?? {}));
  const discoveredNames = Object.keys(context.state.processes);
  if (config?.name !== project || services.length === 0 || services.length + discoveredNames.length > 6) {
    refuse('Compose must contain one to six named parts total for this run.');
  }
  if (Object.keys(config).some(key => !['name', 'services', 'volumes', 'networks', 'configs', 'secrets'].includes(key))) {
    refuse('unsupported Compose project setting.');
  }
  const notes = [];
  for (const [name, service] of services) {
    if (!namePattern.test(name) || name === 'all' || discoveredNames.includes(name)) refuse('Compose service names must be unique part names.');
    if (Object.hasOwn(service, 'container_name') || service.privileged || service.pid === 'host' || service.network_mode === 'host') {
      refuse('container_name, host PID/network modes and privileged containers are not allowed.');
    }
    if (Object.keys(service).some(key => !serviceKeys.has(key)) || service.network_mode || service.pid ||
        service.profiles?.length || (service.scale !== undefined && service.scale !== 1)) {
      refuse('Compose service uses an unsupported setting for isolated, single-container parts.');
    }
    if (typeof service.image !== 'string' || !service.image || service.image.startsWith('-') || service.image.includes('$')) {
      refuse('each Compose service needs a fixed image that already exists on this computer.');
    }
    delete service.build;
    service.pull_policy = 'never';
    service.labels = { ...labelObject(service.labels), [runLabel]: context.runId };
    await verifyMounts(context.copy, service);
    for (const port of service.ports ?? []) {
      if (port.host_ip !== '127.0.0.1') {
        const number = String(port.published || port.target);
        if (!/^\d+(?:-\d+)?$/.test(number)) refuse('Docker did not normalize a published port.');
        notes.push(`port ${number} of ${name} is reachable from your network while the run lasts`);
      }
    }
  }
  const resources = [];
  for (const kind of ['network', 'volume']) {
    for (const [key, resource] of entries(config[`${kind}s`])) {
      const name = `${project}_${key}`;
      const driver = kind === 'network' ? 'bridge' : 'local';
      if (!resourcePattern.test(key) || resource.external || resource.name !== name || resource.driver_opts ||
          (resource.driver && resource.driver !== driver) || (resource.ipam?.driver && resource.ipam.driver !== 'default')) {
        refuse(`Compose ${kind}s must be project-owned, local and have no external name or driver options.`);
      }
      resource.labels = { ...labelObject(resource.labels), [runLabel]: context.runId };
      resources.push({ kind, name });
    }
  }
  for (const kind of ['configs', 'secrets']) {
    for (const [, setting] of entries(config[kind])) {
      if (setting.external || !Object.hasOwn(setting, 'file')) refuse(`Compose ${kind} must come from files inside the copy.`);
      setting.file = await insideCopy(context.copy, setting.file, 'file', `Compose ${kind} must come from files inside the copy.`);
    }
  }
  return { notes, resources, services: services.map(([name]) => name) };
}

function composeArgs(record, file) {
  return ['compose', '-p', record.project, '--project-directory', record.projectDir, '-f', file];
}

async function inventory(command, context, record, mode) {
  const ids = lines(await command(['container', 'ls', '-aq', '--no-trunc', '--filter', `label=${projectLabel}=${record.project}`], 'could not list Compose containers.'));
  const checked = [];
  for (const id of ids) {
    if (!idPattern.test(id)) refuse('Docker returned an invalid container identifier.');
    const found = parseJson(await command(['inspect', '--type', 'container', '--format', '{{json .}}', id], 'could not verify a Compose container.'));
    const labels = found.Config?.Labels;
    const name = labels?.[serviceLabel];
    if (!fullIdPattern.test(found.Id) || !found.Id.startsWith(id) || labels?.[projectLabel] !== record.project ||
        labels?.[runLabel] !== context.runId || !record.services.includes(name) || checked.some(item => item.name === name)) {
      refuse('Compose container ownership labels did not match this run.');
    }
    if (mode === 'empty' || (mode === 'recorded' && record.containers[name]?.id !== found.Id)) {
      refuse('a Compose container was not started by this run.');
    }
    checked.push({ name, id: found.Id, state: found.State, ports: found.NetworkSettings?.Ports });
  }
  return checked;
}

async function checkResources(command, context, record, mode = 'owned') {
  for (const { kind, name } of record.resources) {
    const names = lines(await command([kind, 'ls', '--format', '{{.Name}}', '--filter', `name=${name}`], `could not verify Compose ${kind}s.`));
    if (!names.includes(name)) continue;
    if (mode === 'empty') refuse(`a Compose ${kind} with this run's project name already exists.`);
    if (mode === 'removed') refuse(`a Compose ${kind} remains after stop.`);
    const labels = parseJson(await command([kind, 'inspect', '--format', '{{json .Labels}}', name], `could not verify a Compose ${kind}.`));
    if (labels?.[projectLabel] !== record.project || labels?.[runLabel] !== context.runId) {
      refuse(`Compose ${kind} ownership labels did not match this run.`);
    }
  }
}

function setContainers(record, entries) {
  record.containers = Object.fromEntries(entries.map(({ name, id }) => [name, { id }]));
}

async function currentCompose(context, { verifyFile = false } = {}) {
  const record = context.state.compose;
  if (!record) refuse('this run has no Compose parts.');
  const snapshot = path.join(context.dir, 'compose-run.json');
  const project = `breakit-${context.runId.slice(0, 8)}`;
  if (record.project !== project || !Array.isArray(record.services) || !Array.isArray(record.resources) ||
      !record.containers || typeof record.fingerprint !== 'string' || typeof record.endpoint !== 'string' ||
      record.endpoint !== await localEndpoint()) refuse('Compose registry or local Docker endpoint could not be verified.');
  const command = docker(context, record.endpoint);
  if (record.engine !== await engineId(command)) refuse('the local Docker engine has changed since this run started.');
  if (verifyFile) {
    const info = await lstat(snapshot).catch(() => refuse('the saved Compose file is missing.'));
    if (!info.isFile()) refuse('the saved Compose file changed.');
    const contents = await readFile(snapshot);
    if (digest(contents) !== record.fingerprint) refuse('the saved Compose file changed.');
    await verifySavedPaths(context.copy, parseJson(contents));
    const projectDir = await realpath(record.projectDir).catch(() => refuse('the copied Compose directory is missing.'));
    if (projectDir !== record.projectDir || (projectDir !== context.copy && !projectDir.startsWith(context.copy + path.sep))) {
      refuse('the copied Compose directory moved.');
    }
  }
  return { record, command, snapshot };
}

export async function startCompose(context, input, args = []) {
  const selected = serviceNames(args);
  if (context.state.compose) refuse('this run already has a Compose file.');
  if (typeof input !== 'string' || path.isAbsolute(input)) refuse('Compose file must be relative to the copy.');
  const file = await insideCopy(context.copy, input, 'file', 'Compose file is outside the copy or is not a regular file.');
  if ((await stat(file)).size > 1024 * 1024) refuse('Compose file is over 1 MiB.');
  const original = await readFile(file, 'utf8');
  checkComposeSource(original);
  const project = `breakit-${context.runId.slice(0, 8)}`;
  const endpoint = await localEndpoint();
  const command = docker(context, endpoint);
  const record = { project, endpoint, projectDir: path.dirname(file), engine: await engineId(command), containers: {}, pending: true };
  const config = parseJson(await command([...composeArgs(record, '-'), '--profile', '*', 'config', '--format', 'json', '--no-env-resolution'],
    'Docker could not validate the Compose file. Its output was hidden.', { input: original }));
  if (selected.length) selectServices(config, selected);
  const { notes, resources, services } = await verifiedConfig(context, config, project);
  Object.assign(record, { resources, services });
  await inventory(command, context, record, 'empty');
  await checkResources(command, context, record, 'empty');
  for (const service of Object.values(config.services)) {
    await command(['image', 'inspect', '--format', '{{.Id}}', '--', service.image],
      'images must already exist on this computer; break-it never downloads or builds them — ask the owner');
  }
  const snapshot = path.join(context.dir, 'compose-run.json');
  const contents = JSON.stringify(config);
  await writeFile(snapshot, contents, { mode: 0o600, flag: 'wx' });
  record.fingerprint = digest(contents);
  context.state.compose = record;
  await context.save();
  const only = selected.length ? ['--no-deps', '--', ...selected] : [];
  await command([...composeArgs(record, snapshot), ...upFlags, ...only], 'Compose did not start. The run was kept for cleanup.');
  await refreshContainers(context, record, command, snapshot);
  if (Object.keys(record.containers).length !== services.length) refuse('Compose did not create every service. The run was kept for cleanup.');
  record.pending = false;
  await context.save();
  return [...notes, ...entries(record.containers).map(([name, part]) => `part ${name} started (container ${part.id.slice(0, 12)})`)];
}

async function refreshContainers(context, record, command, snapshot) {
  const ids = lines(await command([...composeArgs(record, snapshot), 'ps', '-q', '-a'], 'could not list started Compose services.'));
  const containers = await inventory(command, context, record, 'owned');
  if (ids.length !== containers.length || ids.some(id => !idPattern.test(id) || !containers.some(part => part.id.startsWith(id)))) {
    refuse('Compose service IDs did not match this run’s container inventory.');
  }
  setContainers(record, containers);
  await context.save();
  return containers;
}

export function hasContainer(context, name) {
  return Object.hasOwn(context.state.compose?.containers ?? {}, name);
}

export async function containerStatuses(context) {
  if (!context.state.compose || context.state.compose.stopped) return [];
  const { record, command } = await currentCompose(context);
  const actual = await inventory(command, context, record, record.pending ? 'owned' : 'recorded');
  const known = record.pending ? { ...record.containers, ...Object.fromEntries(actual.map(item => [item.name, item])) } : record.containers;
  return entries(known).map(([name, part]) => {
    const state = actual.find(item => item.name === name && item.id === part.id)?.state;
    return { name, kind: 'container', id: part.id, code: state?.ExitCode,
      status: state?.Paused ? 'paused' : state?.Running ? 'running' : 'exited' };
  });
}

export async function containerLog(context, name) {
  const { record, command } = await currentCompose(context);
  if (!hasContainer(context, name)) refuse('unknown Compose part.');
  const actual = await inventory(command, context, record, 'recorded');
  const target = actual.find(part => part.name === name);
  if (!target) refuse('part is not running');
  const raw = await command(['logs', '--tail', '40', target.id], 'could not read the Compose part log.', { includeStderr: true });
  const masked = redactSecrets(maskLoginValues(raw), { minimumLength: 1 }).replace(/\r?\n$/, '')
    .split(/\r?\n/).slice(-40).map(safeLabel).join('\n');
  const bytes = Buffer.from(masked);
  let start = Math.max(0, bytes.length - 4096);
  while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start++;
  return new StringDecoder('utf8').write(bytes.subarray(start));
}

export async function composeProbePorts(context, { ipv6 = false } = {}) {
  if (!context.state.compose || context.state.compose.stopped) return new Set();
  const { record, command } = await currentCompose(context);
  const actual = await inventory(command, context, record, 'recorded');
  const addresses = ipv6 ? ['::1', '::'] : ['127.0.0.1', '0.0.0.0'];
  return new Set(actual.flatMap(part => entries(part.ports).flatMap(([protocol, bindings]) =>
    protocol.endsWith('/tcp') ? (bindings ?? []).filter(binding => addresses.includes(binding.HostIp) &&
      /^\d{1,5}$/.test(binding.HostPort)).map(binding => Number(binding.HostPort)) : [])));
}

export async function changeContainer(context, name, action) {
  const { record, command, snapshot } = await currentCompose(context, { verifyFile: action === 'recreate' });
  if (!hasContainer(context, name) || record.pending) refuse('Compose part was not fully recorded.');
  const owned = await inventory(command, context, record, 'recorded');
  const target = owned.find(part => part.name === name);
  if (!target) refuse('part is not running');
  const failure = `could not ${action} the Compose part.`;
  if (action === 'recreate') {
    if (!target.state?.Running || target.state.Paused) refuse('part is not running');
    await checkResources(command, context, record);
    record.pending = true;
    await context.save();
    let failed;
    try { await command([...composeArgs(record, snapshot), ...upFlags, '--force-recreate', '--no-deps', '--', name], failure); }
    catch (error) { failed = error; }
    const active = await refreshContainers(context, record, command, snapshot);
    const replacement = active.find(part => part.name === name);
    if (!replacement?.state?.Running || replacement.state.Paused) refuse('the recreated Compose part is not running.');
    if (owned.some(part => part.name !== name && record.containers[part.name]?.id !== part.id)) {
      refuse('a different Compose service changed during recreate.');
    }
    record.pending = false;
    await context.save();
    if (failed) throw failed;
    if (replacement.id === target.id) refuse('Compose did not return a new container ID.');
    return { id: replacement.id };
  }
  if (!['stop', 'start', 'pause', 'unpause'].includes(action)) refuse('unsupported Compose part action.');
  if (action === 'stop') {
    if (!target.state?.Running) refuse('part is not running');
    if (target.state.Paused) {
      await command(['unpause', target.id], 'could not resume the Compose part for stop.');
      const verified = await inventory(command, context, record, 'recorded');
      if (!verified.some(part => part.id === target.id)) refuse('part is not running');
    }
  }
  await command(action === 'stop' ? ['stop', '-t', '5', target.id] : [action, target.id], failure);
  return { id: target.id };
}

export async function stopCompose(context) {
  if (!context.state.compose || context.state.compose.stopped) return [];
  try {
    const { record, command, snapshot } = await currentCompose(context, { verifyFile: true });
    const mode = record.pending ? 'owned' : 'recorded';
    let owned = await inventory(command, context, record, mode);
    await checkResources(command, context, record);
    for (const target of owned.filter(part => part.state?.Paused)) {
      if (!owned.some(part => part.id === target.id)) refuse('Compose part ownership could not be verified for stop.');
      await command(['unpause', target.id], 'could not resume a Compose part for stop.');
      owned = await inventory(command, context, record, mode);
    }
    await command([...composeArgs(record, snapshot), 'down', '-v', '--remove-orphans'], 'could not stop the Compose parts.');
    if ((await inventory(command, context, record, 'owned')).length) refuse('Compose parts are still present after stop.');
    await checkResources(command, context, record, 'removed');
    record.containers = {};
    record.pending = false;
    record.stopped = true;
    await context.save();
    return owned.map(part => `part ${part.name} stopped`);
  } catch (error) {
    const services = context.state.compose.services;
    const names = Array.isArray(services) ? services.filter(name => namePattern.test(name)).join(', ') : '';
    throw new Error(`${error.message}${names ? ` (Compose parts: ${names})` : ''}`);
  }
}
