import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { cli, project as scratchProject } from './helpers.mjs';
import { copyProject } from '../scripts/lib/copy.mjs';
import { runPath } from '../scripts/lib/runs.mjs';
import { removeRun } from '../scripts/lib/cleanup.mjs';
import { checkComposeSource } from '../scripts/lib/compose-source.mjs';
import { changeContainer, composeProbePorts, containerLog, containerStatuses, startCompose, stopCompose } from '../scripts/lib/compose-parts.mjs';

const runId = 'a1234567-0123-4567-8901-234567890abc';
const project = `breakit-${runId.slice(0, 8)}`;
const firstId = 'a'.repeat(64);
const nextId = 'b'.repeat(64);
const originalPath = process.env.PATH;

// Only this executable stands in for Docker. It models label ownership and
// state transitions without opening sockets or starting real containers.
const dockerStub = String.raw`
const fs = require('node:fs');
const args = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync('stub.json', 'utf8'));
fs.appendFileSync('calls.ndjson', JSON.stringify(args) + '\n');
if (args[0] !== '--host' || !/^(?:unix:\/\/|npipe:\/\/)/.test(args[1]) || process.env.DOCKER_HOST || process.env.DOCKER_CONTEXT) process.exit(91);
const command = args.slice(2);
let output = '';
const ids = [state.id, state.cache?.id].filter(Boolean).join('\n');
const current = state.cache && command.at(-1) === state.cache.id ? state.cache : state;
function writeState() { fs.writeFileSync('stub.json', JSON.stringify(state)); }
if (command[0] === 'info') {
  if (state.offline) { console.error('Cannot connect to the Docker daemon'); process.exit(1); }
  output = state.engine || 'fixture-engine-0001';
} else if (command[0] === 'compose') {
  if (command.includes('config')) {
    if (command[command.indexOf('-f') + 1] !== '-' || !fs.readFileSync(0, 'utf8').startsWith('services:')) process.exit(94);
    output = JSON.stringify(state.config);
  }
  else if (command.includes('up')) {
    const manifest = JSON.parse(fs.readFileSync(command[command.indexOf('-f') + 1], 'utf8'));
    state.id = command.includes('--force-recreate') ? '${nextId}' : '${firstId}';
    state.labels = { ...manifest.services.db.labels, 'com.docker.compose.project': manifest.name, 'com.docker.compose.service': 'db' };
    if (manifest.services.cache) state.cache = { id: 'c'.repeat(64), labels: { ...manifest.services.cache.labels,
      'com.docker.compose.project': manifest.name, 'com.docker.compose.service': 'cache' } };
    state.running = true;
    writeState();
    if (state.failUp) { console.error('synthetic private error'); process.exit(1); }
  } else if (command.includes('ps')) output = ids;
  else if (command.includes('down')) {
    state.id = null;
    delete state.cache;
    writeState();
  } else process.exit(92);
} else if (command[0] === 'container' && command[1] === 'ls') output = ids;
else if (command[0] === 'inspect') output = JSON.stringify({ Id: current.id, Config: { Labels: current.labels },
  State: { Running: state.running, Paused: state.paused, ExitCode: state.running ? 0 : 3 },
  NetworkSettings: { Ports: { '80/tcp': [{ HostIp: '127.0.0.1', HostPort: '48881' },
    { HostIp: '192.0.2.11', HostPort: '48882' }, { HostIp: '::', HostPort: '48883' }] } } });
else if (command[0] === 'image' && command[1] === 'inspect') {
  if (state.missingImage) { console.error('no such image'); process.exit(1); }
  output = 'present';
} else if (command[0] === 'network' || command[0] === 'volume') {
  if (command[1] === 'ls' && state.resourceCollision) output = state.resourceCollision;
  else if (command[1] === 'inspect') output = JSON.stringify({});
} else if (command[0] === 'logs') {
  output = 'ok\n'.repeat(40);
  console.error('DB_PASSWORD=fixture-private-value');
} else if (['stop', 'start', 'pause', 'unpause'].includes(command[0])) {
  if (command[0] === 'stop') state.running = false;
  if (command[0] === 'start') state.running = true;
  if (command[0] === 'pause') state.paused = true;
  if (command[0] === 'unpause') state.paused = false;
  writeState();
} else process.exit(93);
process.stdout.write(output);
`;

async function stubPath(t) {
  const folder = await mkdtemp(path.join(tmpdir(), 'break-it-docker-bin-'));
  const stub = path.join(folder, 'docker');
  await writeFile(stub, `#!${process.execPath}\n${dockerStub}`);
  await chmod(stub, 0o700);
  process.env.PATH = `${folder}${path.delimiter}${originalPath}`;
  t.after(async () => {
    process.env.PATH = originalPath;
    await rm(folder, { recursive: true, force: true });
  });
}

async function fixture(t, modify = () => {}) {
  const temp = await mkdtemp(path.join(tmpdir(), 'break-it-compose-test-'));
  const dir = await realpath(temp);
  t.after(() => rm(temp, { recursive: true, force: true }));
  const copy = path.join(dir, 'copy');
  await mkdir(copy);
  await writeFile(path.join(copy, 'compose.yaml'), 'services:\n  db:\n    image: fixture-local\n');
  const stateFile = path.join(dir, 'stub.json');
  const stub = { config: { name: project, services: { db: { image: 'fixture-local' } },
    networks: { default: { name: `${project}_default`, ipam: {} } },
    volumes: { stock: { name: `${project}_stock` } } } };
  modify(stub);
  await writeFile(stateFile, JSON.stringify(stub));
  const context = { dir, copy, runId, state: { processes: {}, compose: null }, save: async () => {} };
  return {
    context,
    async update(modifier) {
      const current = JSON.parse(await readFile(stateFile, 'utf8'));
      modifier(current);
      await writeFile(stateFile, JSON.stringify(current));
    },
    async calls() {
      const bytes = await readFile(path.join(dir, 'calls.ndjson'), 'utf8').catch(() => '');
      return bytes.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    },
  };
}

test('Compose validates and restores only this run’s local resources with a Docker PATH stub', { skip: process.platform === 'win32' }, async t => {
  await stubPath(t);
  for (const [label, update, expected] of [
    ['external volume', stub => { stub.config.volumes.stock.external = true; }, /project-owned/],
    ['external network', stub => { stub.config.networks.default.external = true; }, /project-owned/],
    ['container name', stub => { stub.config.services.db.container_name = 'foreign'; }, /container_name/],
    ['outside bind', stub => { stub.config.services.db.volumes = [{ type: 'bind', source: '/', target: '/stock' }]; }, /outside the copy/],
    ['ambiguous interpolated bind', stub => { stub.config.services.db.volumes = [{ type: 'bind', source: './$HOME', target: '/stock' }]; }, /outside the copy/],
    ['Docker socket', stub => { stub.config.services.db.volumes = [{ type: 'bind', source: '/var/run/docker.sock', target: '/sock' }]; }, /Docker socket/],
    ['host network', stub => { stub.config.services.db.network_mode = 'host'; }, /host PID\/network/],
    ['host PID', stub => { stub.config.services.db.pid = 'host'; }, /host PID\/network/],
    ['privileged', stub => { stub.config.services.db.privileged = true; }, /privileged/],
    ['unknown host settings', stub => { stub.config.services.db.use_api_socket = true; }, /unsupported setting/],
    ['preexisting project volume', stub => { stub.resourceCollision = `${project}_stock`; }, /already exists/],
    ['container with wrong project label', stub => { stub.id = firstId; stub.labels = {}; }, /ownership labels/],
    ['missing image', stub => { stub.missingImage = true; }, /images must already exist/],
    ['daemon offline', stub => { stub.offline = true; }, /Docker is not installed or not running/],
  ]) {
    await t.test(`refuses ${label} before up`, async child => {
      const { context, calls } = await fixture(child, update);
      await assert.rejects(startCompose(context, 'compose.yaml'), expected);
      assert.equal(context.state.compose, null);
      assert.ok((await calls()).every(args => !args.includes('up')));
    });
  }

  await t.test('binds the local endpoint and refreshed ID and checks labels before every state change', async child => {
    const previousHost = process.env.DOCKER_HOST;
    const previousContext = process.env.DOCKER_CONTEXT;
    process.env.DOCKER_HOST = 'ssh://example.invalid';
    process.env.DOCKER_CONTEXT = 'outside';
    child.after(() => {
      if (previousHost === undefined) delete process.env.DOCKER_HOST;
      else process.env.DOCKER_HOST = previousHost;
      if (previousContext === undefined) delete process.env.DOCKER_CONTEXT;
      else process.env.DOCKER_CONTEXT = previousContext;
    });
    const { context, update, calls } = await fixture(child, stub => {
      stub.config.services.db.ports = [{ host_ip: '0.0.0.0', target: 80, published: '48881' }];
    });
    const notices = await startCompose(context, 'compose.yaml');
    assert.ok(notices.includes('port 48881 of db is reachable from your network while the run lasts'));
    assert.equal(context.state.compose.containers.db.id, firstId);
    assert.deepEqual(await composeProbePorts(context), new Set([48881]));
    assert.deepEqual(await composeProbePorts(context, { ipv6: true }), new Set([48883]));
    await changeContainer(context, 'db', 'pause');
    assert.equal((await containerStatuses(context))[0].status, 'paused');
    await changeContainer(context, 'db', 'stop');
    const [stopped] = await containerStatuses(context);
    assert.equal(stopped.status, 'exited');
    assert.equal(stopped.code, 3);
    await changeContainer(context, 'db', 'start');
    assert.equal((await changeContainer(context, 'db', 'recreate')).id, nextId);
    assert.equal((await containerStatuses(context))[0].status, 'running');
    const log = await containerLog(context, 'db');
    assert.ok(log.includes('DB_PASSWORD='));
    assert.ok(!log.includes('fixture-private-value'));
    assert.ok(log.split('\n').length <= 40);
    const priorCalls = (await calls()).length;
    await update(stub => { stub.labels['com.docker.compose.project'] = 'someone-else'; });
    await assert.rejects(changeContainer(context, 'db', 'stop'), /ownership labels/);
    await assert.rejects(stopCompose(context), /ownership labels/);
    await update(stub => { stub.labels['com.docker.compose.project'] = project; stub.labels['local.break-it.run'] = 'different-run'; });
    await assert.rejects(changeContainer(context, 'db', 'pause'), /ownership labels/);
    assert.ok((await calls()).slice(priorCalls).every(args => !args.includes('stop') && !args.includes('down')));
    await update(stub => { stub.labels['local.break-it.run'] = runId; });
    assert.deepEqual(await stopCompose(context), ['part db stopped']);
    await update(stub => { stub.offline = true; });
    assert.deepEqual(await stopCompose(context), []);
    const callRows = await calls();
    for (const args of callRows.filter(args => args.includes('up'))) {
      assert.equal(args[args.indexOf('--pull') + 1], 'never');
      assert.ok(args.includes('--no-build'));
    }
    assert.ok(callRows.some(args => args.includes('--force-recreate') && args.includes('--no-deps')));
    assert.ok(callRows.some(args => args.includes('down') && args.includes('-v') && args.includes('--remove-orphans')));
  });

  await t.test('keeps ownership metadata if up fails partway, so cleanup can stop the created service', async child => {
    const { context } = await fixture(child, stub => { stub.failUp = true; });
    await assert.rejects(startCompose(context, 'compose.yaml'), { message: 'Refused: Compose did not start. The run was kept for cleanup.' });
    assert.equal(context.state.compose.pending, true);
    assert.deepEqual(await stopCompose(context), ['part db stopped']);
  });

  await t.test('refuses missing Docker without falling back to a shell or selected context', async child => {
    const { context, calls } = await fixture(child);
    const priorPath = process.env.PATH;
    process.env.PATH = path.join(context.dir, 'nonexistent');
    try { await assert.rejects(startCompose(context, 'compose.yaml'), /Docker is not installed or not running/); }
    finally { process.env.PATH = priorPath; }
    assert.deepEqual(await calls(), []);
  });
});

test('Compose selection starts only named services from a mixed project', { skip: process.platform === 'win32' }, async t => {
  await stubPath(t);
  const { context, calls } = await fixture(t, ({ config }) => {
    config.services.app = { build: { context: '.' } };
    config.services.db.depends_on = { app: { condition: 'service_started' } };
    config.services.db.volumes = [{ type: 'volume', source: 'stock', target: '/data' }];
    config.volumes.other = { external: true };
  });
  await writeFile(path.join(context.copy, 'compose.yaml'), [
    'services:', '  app:', '    build: .', '  db:', '    image: fixture-local # Important!',
    '    depends_on: [app]', '    volumes: ["stock:/data"]', '    healthcheck:',
    '      test: ["CMD-SHELL", "echo \\"Hello!\\""]', 'volumes:', '  stock:', '  other:', '    external: true',
  ].join('\n'));
  await assert.rejects(startCompose(context, 'compose.yaml'), /fixed image/);
  await assert.rejects(startCompose(context, 'compose.yaml', ['--service', 'app']), /fixed image/);
  await assert.rejects(startCompose(context, 'compose.yaml', ['--service', 'absent']), /unknown Compose service/);
  await assert.rejects(startCompose(context, 'compose.yaml', ['--service']), /--service/);
  assert.ok((await calls()).every(args => !args.includes('up')));
  await startCompose(context, 'compose.yaml', ['--service', 'db']);
  const snapshot = JSON.parse(await readFile(path.join(context.dir, 'compose-run.json'), 'utf8'));
  assert.deepEqual(Object.keys(snapshot.services), ['db']);
  assert.equal(snapshot.services.db.depends_on, undefined);
  assert.equal(snapshot.services.db.pull_policy, 'never');
  assert.deepEqual(Object.keys(snapshot.volumes), ['stock']);
  assert.equal(snapshot.volumes.stock.labels['local.break-it.run'], runId);
  assert.deepEqual(context.state.compose.services, ['db']);
  assert.equal((await changeContainer(context, 'db', 'recreate')).id, nextId);
  assert.deepEqual(await stopCompose(context), ['part db stopped']);
  const rows = await calls();
  assert.deepEqual(rows.filter(args => args.includes('image')).map(args => args.at(-1)), ['fixture-local']);
  const up = rows.filter(args => args.includes('up')).map(args => args.slice(args.indexOf('up')));
  assert.deepEqual(up, [
    ['up', '-d', '--pull', 'never', '--no-build', '--no-deps', '--', 'db'],
    ['up', '-d', '--pull', 'never', '--no-build', '--force-recreate', '--no-deps', '--', 'db'],
  ]);
});

test('part compose accepts repeated --service and cleans up only registered parts', { skip: process.platform === 'win32' }, async t => {
  await stubPath(t);
  const source = await scratchProject(t);
  await writeFile(path.join(source, 'compose.yaml'), 'services:\n  app: {build: .}\n  db: {image: db-local}\n  cache: {image: cache-local}\n');
  const id = await copyProject(source);
  const dir = await runPath(id);
  let cleaned = false;
  try {
    const name = 'breakit-' + id.slice(0, 8);
    await writeFile(path.join(dir, 'stub.json'), JSON.stringify({ config: { name,
      services: { app: { build: '.' }, db: { image: 'db-local' }, cache: { image: 'cache-local' } } } }));
    const started = cli('part', id, 'compose', '--file', 'compose.yaml', '--service', 'db', '--service', 'cache');
    assert.equal(started.status, 0, started.stderr);
    assert.match(started.stdout, /part db started/);
    assert.match(started.stdout, /part cache started/);
    assert.doesNotMatch(started.stdout, /part app/);
    const snapshot = JSON.parse(await readFile(path.join(dir, 'compose-run.json'), 'utf8'));
    assert.equal(snapshot.networks.default.labels['local.break-it.run'], id);
    const rows = (await readFile(path.join(dir, 'calls.ndjson'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(rows.find(args => args.includes('up')).slice(-4), ['--no-deps', '--', 'db', 'cache']);
    const result = cli('cleanup', id);
    cleaned = result.status === 0;
    assert.equal(cleaned, true, result.stderr);
  } finally {
    if (cleaned) assert.equal(cli('cleanup', id).status, 0);
    else await removeRun(id);
  }
});

test('Compose service selection keeps the existing isolation checks', { skip: process.platform === 'win32' }, async t => {
  await stubPath(t);
  for (const [label, change, expected] of [
    ['external volume', (db, config) => {
      config.volumes.stock.external = true;
      db.volumes = [{ type: 'volume', source: 'stock', target: '/data' }];
    }, /project-owned/],
    ['external network', (db, config) => { config.networks.default.external = true; }, /project-owned/],
    ['Docker socket', db => { db.volumes = [{ type: 'bind', source: '/var/run/docker.sock', target: '/sock' }]; }, /Docker socket/],
    ['host network', db => { db.network_mode = 'host'; }, /host PID\/network/],
    ['outside bind', db => { db.volumes = [{ type: 'bind', source: '/', target: '/data' }]; }, /outside the copy/],
    ['outside env file', db => { db.env_file = [{ path: '/' }]; }, /outside the copy/],
    ['external secret', (db, config) => {
      config.secrets = { secret: { external: true } };
      db.secrets = [{ source: 'secret' }];
    }, /inside the copy/],
  ]) {
    await t.test('refuses ' + label, async child => {
      const { context, calls } = await fixture(child, ({ config }) => {
        config.services.app = { build: '.' };
        change(config.services.db, config);
      });
      await assert.rejects(startCompose(context, 'compose.yaml', ['--service', 'db']), expected);
      assert.ok((await calls()).every(args => !args.includes('up')));
    });
  }
});

test('Compose ignores file-loading words only in full-line and trailing comments', () => {
  checkComposeSource('# we include redis later\nservices:\n  db:\n    image: local\n');
  checkComposeSource('\uFEFF# include later\nservices:\n  db:\n    image: local\n');
  assert.throws(() => checkComposeSource('\uFEFF"x # include": local'), /unsupported file-loading/);
  checkComposeSource('services:\r\n  # extends example\r\n  db:\r\n    image: "x # y"\t# label_file later');
  checkComposeSource("image: 'it''s # local' # include\ncommand: \"x \\\" # y\" # extends");
  for (const word of ['include', 'extends', 'label_file']) {
    for (const line of [word + ': other # comment', 'image: "x # ' + word + '"',
      "image: 'x # " + word + "'", 'image: x#' + word, 'image: "x\n  # ' + word + '"',
      'command: |\n  # ' + word, 'command: >-\n  echo x # ' + word]) {
      assert.throws(() => checkComposeSource(line), /unsupported file-loading/, line);
    }
  }
});

test('Compose refuses tags, file loaders and escaped keys or paths before running Docker', { skip: process.platform === 'win32' }, async t => {
  await stubPath(t);
  const { context, calls } = await fixture(t);
  for (const setting of [
    '!!str image: local', 'image: !override local', 'volumes: [!tag path]', 'extends: base',
    'include: other.yml', 'label_file: labels', '"im\\u0061ge": local', '"inc\\x6cude": other.yml',
    'volumes: ["\\x2foutside:/data"]', 'image: "exa\\u006dple"', 'image: "foo # \\u0062ar"',
    '? "im\\u0061ge"\n    : db-local', 'healthcheck: {test: [ ? "ke\\x79"\n      : value ]}',
    'healthcheck: {test: ["CMD", "ok"], label: "line\n#cont", "im\\u0061ge": local}',
    'healthcheck: {test: ["CMD", "ok"]}, "im\\u0061ge": local',
  ]) {
    await writeFile(path.join(context.copy, 'compose.yaml'), 'services:\n  db:\n    ' + setting + '\n');
    await assert.rejects(startCompose(context, 'compose.yaml', ['--service', 'db']), /unsupported file-loading/, setting);
  }
  assert.deepEqual(await calls(), []);
});
