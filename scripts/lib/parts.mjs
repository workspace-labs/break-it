import { execFile, spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, lstat, mkdir, realpath } from 'node:fs/promises';
import { constants as osConstants } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { envName, ownDirectory, partDirectory, partName, readPartStatus, statusPath, workerRecord,
  writePrivateJson } from './part-records.mjs';
import { openPartLog, readPartLog } from './part-log.mjs';

export { withParts } from './part-records.mjs';

const exec = promisify(execFile);
const script = fileURLToPath(import.meta.url);
const workerFlag = '--part-worker';
const posix = process.platform === 'darwin' || process.platform === 'linux';
const psPath = process.platform === 'darwin' ? '/bin/ps' : '/usr/bin/ps';
const denied = new Set(['sudo', 'su', 'doas', 'docker', 'kill', 'pkill', 'killall', 'rm',
  'sh', 'bash', 'zsh', 'fish', 'cmd', 'powershell', 'pwsh', 'dash', 'ash', 'csh', 'tcsh',
  'ksh', 'busybox', 'env', 'nohup', 'xargs', 'exec', 'timeout', 'nice', 'setsid', 'script', 'stdbuf']);

function checkProgramName(file) {
  const name = path.basename(file).replace(/\.(exe|cmd|bat|com)$/i, '').toLowerCase();
  if (denied.has(name)) throw new Error('Refused: shells and system-control programs cannot be started as parts.');
}

async function onPath(name, searchPath) {
  for (const folder of (searchPath ?? '').split(path.delimiter)) {
    if (!path.isAbsolute(folder)) continue;
    try {
      const candidate = await realpath(path.join(folder, name));
      if (!(await lstat(candidate)).isFile()) continue;
      await access(candidate, constants.X_OK);
      return candidate;
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) throw error;
    }
  }
  return null;
}

export async function runDocker(args, { cwd, env, includeStderr = false, input }) {
  const docker = await onPath(process.platform === 'win32' ? 'docker.exe' : 'docker', process.env.PATH);
  if (!docker) throw Object.assign(new Error('Docker is not installed or not running'), { code: 'ENOENT' });
  const command = exec(docker, args, { cwd, env, shell: false, timeout: 20_000,
    maxBuffer: 2 * 1024 * 1024, windowsHide: true });
  // Docker may exit without consuming input. Its exit status is authoritative.
  command.child.stdin?.on('error', () => {});
  command.child.stdin?.end(input);
  const result = await command;
  return includeStderr ? result.stdout + result.stderr : result.stdout;
}

async function resolveProgram(copy, cwd, program) {
  if (!program || path.isAbsolute(program) || /[\r\n\0]/.test(program)) {
    throw new Error('Refused: use a bare program name or an executable path inside the copy.');
  }
  checkProgramName(program);
  let file;
  if (program.includes('/') || program.includes('\\')) {
    const requested = path.resolve(cwd, program);
    file = await realpath(requested).catch(() => null);
    if (!requested.startsWith(copy + path.sep) || !file?.startsWith(copy + path.sep)) {
      throw new Error('Refused: executable path must stay inside the copy.');
    }
    if (!(await lstat(file)).isFile()) throw new Error('Refused: part program is not a file.');
    await access(file, constants.X_OK).catch(() => { throw new Error('Refused: part program is not executable.'); });
  } else {
    file = await onPath(program, process.env.PATH);
    if (!file) throw new Error('Refused: part program was not found on PATH.');
  }
  checkProgramName(file);
  return file;
}

function checkSpec({ program, args, env, ready }) {
  if (typeof program !== 'string' || !Array.isArray(args) ||
    args.some(arg => typeof arg !== 'string' || arg.includes('\0')) ||
    !env || typeof env !== 'object' || Array.isArray(env) || Object.keys(env).length > 20 ||
    Object.entries(env).some(([key, value]) => !envName.test(key) || typeof value !== 'string' || value.includes('\0')) ||
    ready !== undefined && typeof ready !== 'string') {
    throw new Error('Refused: invalid program, arguments, or environment.');
  }
}

async function ps(args) {
  const command = exec(psPath, args, { env: { LC_ALL: 'C' }, shell: false, timeout: 3000, maxBuffer: 2 * 1024 * 1024 });
  try {
    return { stdout: (await command).stdout, helperPid: command.child.pid };
  } catch (error) {
    if (error.code === 1 && !error.stdout && !error.stderr) return { stdout: '', helperPid: command.child.pid };
    throw new Error('Refused: cannot verify process ownership on this computer.');
  }
}

async function processIdentity(pid, runId, name, launch) {
  if (!Number.isSafeInteger(pid) || pid <= 1) return null;
  const { stdout: row } = await ps(['-ww', '-o', 'pgid=,lstart=,stat=,command=', '-p', String(pid)]);
  const fields = /^\s*(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+\d\d:\d\d:\d\d\s+\d{4})\s+(\S+)\s+([^\n]+)\n?$/.exec(row);
  const workerCommand = `${script} ${workerFlag} ${runId} ${name} ${launch}`;
  if (!fields || Number(fields[1]) !== pid || fields[3].startsWith('Z') ||
    !fields[4].endsWith(' ' + workerCommand)) return null;
  return fields[2].replace(/\s+/g, ' ');
}

async function hasMembers(group, except = null) {
  if (!Number.isSafeInteger(group) || group <= 1) return false;
  const { stdout: rows, helperPid } = await ps(['-ax', '-o', 'pid=,pgid=,stat=']);
  return rows.split('\n').some(row => {
    const [pid, pgid, status] = row.trim().split(/\s+/);
    return Number(pgid) === group && Number(pid) !== except && Number(pid) !== helperPid &&
      status && !status.startsWith('Z');
  });
}

function partRecord(context, name) {
  if (!partName.test(name) || !context.state.processes[name]) throw new Error('Refused: part is not recorded in this run.');
  return context.state.processes[name];
}

async function snapshot(context, name, record) {
  const folder = await partDirectory(context.dir);
  const report = await readPartStatus(folder, name, record);
  const pid = record.pid ?? report?.pid;
  const birth = await processIdentity(pid, context.runId, name, record.launch);
  const owned = birth !== null && birth === (record.birth ?? report?.birth);
  const appPid = Number.isSafeInteger(report?.appPid) && report.appPid > 1 ? report.appPid : undefined;
  return { pid, appPid, report, owned, missing: birth === null };
}

async function signalOwned(context, name, record, signal) {
  const { pid, owned } = await snapshot(context, name, record);
  if (!owned) throw new Error('Refused: part is not running.');
  try { process.kill(-pid, signal); }
  catch (error) {
    if (error.code === 'ESRCH') throw new Error('Refused: part is not running.');
    throw new Error('Refused: could not signal the part’s process group.');
  }
}

async function launchProcess(context, name, spec, previousExecutable = null) {
  if (!posix) throw new Error('Refused: run-owned process groups are not supported on this platform.');
  checkSpec(spec);
  const cwd = await ownDirectory(context.copy, spec.dir, { rejectLinks: true });
  const program = await resolveProgram(context.copy, cwd, spec.program);
  if (previousExecutable && previousExecutable !== program) throw new Error('Refused: the part’s executable changed.');
  const folder = await partDirectory(context.dir, true);
  // Fail before spawning when the OS will not let us check ownership later.
  if (!(await ps(['-o', 'lstart=', '-p', String(process.pid)])).stdout.trim()) {
    throw new Error('Refused: cannot verify process ownership on this computer.');
  }
  const previous = context.state.processes[name];
  const { dir, args, env, ready } = spec;
  const record = { dir, args, env, ready, program: spec.program, executable: program,
    launch: randomUUID(), pid: null, birth: null, paused: false, stopped: false };
  context.state.processes[name] = record;
  await context.save();
  const child = spawn(process.execPath, [script, workerFlag, context.runId, name, record.launch], {
    cwd: context.dir, detached: true, shell: false, stdio: 'ignore', env: {
      PATH: process.env.PATH ?? '', TMPDIR: path.dirname(path.dirname(context.dir)),
    },
  });
  let spawnError;
  child.on('error', error => { spawnError = error; });
  child.unref();
  if (child.pid) {
    record.pid = child.pid;
    await context.save();
  }
  const expires = Date.now() + 2000;
  do {
    if (spawnError) {
      if (previous) context.state.processes[name] = previous;
      else delete context.state.processes[name];
      await context.save();
      throw new Error('Refused: could not start the part supervisor.');
    }
    if ((await readPartStatus(folder, name, record))?.exited) break;
    await delay(50);
  } while (Date.now() < expires);
  const now = await snapshot(context, name, record);
  if (!now.owned) throw new Error('Refused: part supervisor ownership could not be confirmed; the run was kept.');
  record.birth = now.report.birth;
  await context.save();
  if (now.report.exited) await retireFailedStart(context, name);
  return { status: now.report.exited ? 'exited' : 'running', pid: now.report.appPid ?? now.pid,
    code: now.report.code, program: path.basename(program), argCount: spec.args.length };
}

// The supervisor can outlive the app, along with any descendants. Only a
// verified stop of the entire group makes a failed launch safe to replace.
export async function retireFailedStart(context, name) {
  await stopProcess(context, name);
  partRecord(context, name).failedStart = true;
  await context.save();
}

// Keep failures visible to list/log until a name or registry slot is needed.
// This only changes the locked in-memory state, saved with the next launch.
export function discardFailedStarts(context, names) {
  const { processes, compose } = context.state;
  const failed = Object.keys(processes).filter(name => processes[name].stopped && processes[name].failedStart);
  for (const name of failed) if (names.includes(name)) delete processes[name];
  const needed = names.length + Object.keys(compose?.containers ?? {}).length;
  for (const name of failed) {
    if (Object.keys(processes).length + needed <= 6) break;
    delete processes[name];
  }
}

export async function startProcess(context, name, spec) {
  if (typeof name !== 'string' || !partName.test(name)) throw new Error('Refused: invalid part name.');
  const containers = context.state.compose?.containers ?? {};
  discardFailedStarts(context, [name]);
  if (context.state.processes[name] || Object.hasOwn(containers, name)) throw new Error('Refused: part name is already in use.');
  if (Object.keys(context.state.processes).length + Object.keys(containers).length >= 6) {
    throw new Error('Refused: a run can have at most six parts.');
  }
  return launchProcess(context, name, spec);
}

export async function processInfo(context, name) {
  const record = partRecord(context, name);
  const { report, owned, pid, appPid, missing } = await snapshot(context, name, record);
  if (!record.stopped && (!owned || !report)) {
    return { status: 'unverified', pid: appPid, reason: missing ? 'supervisor gone' : 'identity mismatch' };
  }
  let status = 'exited';
  if (!record.stopped && owned && report && !report.exited) status = record.paused ? 'paused' : 'running';
  return { status, pid: appPid ?? pid, code: report?.code };
}

export async function signalProcess(context, name, signal) {
  const record = partRecord(context, name);
  if (!posix || !['SIGSTOP', 'SIGCONT'].includes(signal)) throw new Error('Refused: pausing process parts is not supported here.');
  if (record.stopped || signal === 'SIGSTOP' && (await processInfo(context, name)).status !== 'running') {
    throw new Error('Refused: part is not running.');
  }
  await signalOwned(context, name, record, signal);
  record.paused = signal === 'SIGSTOP';
  await context.save();
}

export async function stopProcess(context, name, { cleanup = false } = {}) {
  const record = partRecord(context, name);
  if (record.stopped) return;
  if (!posix) throw new Error('Refused: run-owned process groups are not supported on this platform.');
  const { pid, owned, appPid, missing } = await snapshot(context, name, record);
  if (!owned) {
    if (!cleanup || !Number.isSafeInteger(pid) || await hasMembers(pid)) {
      if (cleanup && missing) {
        const guidance = `supervisor gone; app pid ${appPid ?? 'unknown'} may still run. Verify the app, stop it yourself and run cleanup again.`;
        throw Object.assign(new Error(guidance), { guidance });
      }
      throw new Error('Refused: part is not running.');
    }
  } else {
    if (record.paused) await signalOwned(context, name, record, 'SIGCONT');
    await signalOwned(context, name, record, 'SIGTERM');
    const grace = Date.now() + 5000;
    while (Date.now() < grace && await hasMembers(pid)) await delay(50);
    if (await hasMembers(pid)) {
      await signalOwned(context, name, record, 'SIGKILL');
      const settled = Date.now() + 1000;
      while (Date.now() < settled && await hasMembers(pid)) await delay(50);
    }
    if (await hasMembers(pid)) throw new Error('Refused: the part’s process group did not stop.');
  }
  record.stopped = true;
  record.paused = false;
  await context.save();
}

export async function stopAllProcesses(context) {
  const failures = [];
  for (const name of Object.keys(context.state.processes)) {
    try { await stopProcess(context, name, { cleanup: true }); }
    catch (error) { failures.push(error.guidance ? `${name} — ${error.guidance}` : name); }
  }
  return failures;
}

export async function restartProcess(context, name) {
  const record = partRecord(context, name);
  if (!record.stopped) {
    if ((await processInfo(context, name)).status !== 'exited') {
      throw new Error('Refused: part must be stopped or exited before restarting it.');
    }
    await stopProcess(context, name);
  }
  const { dir, program, args, env, ready } = record;
  return launchProcess(context, name, { dir, program, args, env, ready }, record.executable);
}

export async function processLog(context, name) {
  const record = partRecord(context, name);
  const folder = await partDirectory(context.dir);
  return readPartLog(path.join(folder, `${name}.log`), record);
}

async function work(runId, name, launch) {
  const { dir, record } = await workerRecord(runId, name, launch);
  const folder = await partDirectory(dir);
  const copy = path.join(dir, 'copy');
  checkSpec(record);
  const cwd = await ownDirectory(copy, record.dir, { rejectLinks: true });
  const program = await resolveProgram(copy, cwd, record.program);
  if (program !== record.executable) throw new Error('Refused: the part’s executable changed.');
  const birth = await processIdentity(process.pid, runId, name, launch);
  if (!birth) throw new Error('Refused: the part supervisor is outside its own process group.');
  const report = { pid: process.pid, birth, appPid: null, exited: false, code: null };
  const file = statusPath(folder, name, record);
  // One supervisor may claim a launch, even if the launch script is invoked twice.
  await mkdir(`${file}.worker`, { mode: 0o700 });
  const log = openPartLog(path.join(folder, `${name}.log`), record);
  let stopping = false;
  process.on('SIGTERM', () => { stopping = true; });
  await writePrivateJson(file, report);
  // A caller may have stopped the verified group while the worker was registering.
  if (stopping) { log.close(); return; }
  const child = spawn(program, record.args, { cwd, shell: false, env: { ...process.env, ...record.env },
    stdio: ['ignore', 'pipe', 'pipe'] });
  report.appPid = child.pid ?? null;
  log.capture(child.stdout);
  log.capture(child.stderr);
  let finalCode = null;
  let closed = false;
  child.on('error', () => { finalCode = 1; });
  child.on('exit', (code, signal) => { finalCode = code ?? (128 + osConstants.signals[signal]); });
  child.on('close', () => { closed = true; });
  await writePrivateJson(file, report).catch(() => {});
  for (;;) {
    if (finalCode !== null && !report.exited) {
      report.exited = true;
      report.code = finalCode;
      await writePrivateJson(file, report).catch(() => {});
    }
    if (closed) { log.close(); closed = false; }
    // Keep a known group leader even when the app is gone. Exiting while it
    // still has descendants would force a future cleanup to guess ownership.
    if (stopping && report.exited && !(await hasMembers(process.pid, process.pid))) break;
    await delay(50);
  }
}

if (process.argv[1] === script && process.argv[2] === workerFlag && process.argv.length === 6) {
  work(...process.argv.slice(3)).catch(() => { process.exitCode = 1; });
}
