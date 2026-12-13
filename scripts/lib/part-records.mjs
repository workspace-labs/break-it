import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readSeal, runPath } from './runs.mjs';

export const partName = /^[a-z][a-z0-9-]{0,31}$/;
export const envName = /^[A-Z_][A-Z0-9_]{0,63}$/;
const launchId = /^[0-9a-f-]{36}$/;

async function readPrivateJson(file, limit) {
  let handle;
  try {
    const info = constants.O_NOFOLLOW ? null : await lstat(file);
    if (info && !info.isFile()) throw invalidRecords();
    handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW || 0));
    const opened = await handle.stat();
    // Atomic replacement can retire this inode between open and stat. Its
    // descriptor still reads a complete private snapshot; reject shared links.
    if (!opened.isFile() || opened.nlink > 1 || opened.size > limit ||
      info && (opened.dev !== info.dev || opened.ino !== info.ino)) {
      throw invalidRecords();
    }
    const bytes = Buffer.alloc(opened.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const result = await handle.read(bytes, length, bytes.length - length);
      if (!result.bytesRead) break;
      length += result.bytesRead;
    }
    if (length !== opened.size) throw invalidRecords();
    return JSON.parse(bytes.subarray(0, length).toString('utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw invalidRecords();
  } finally {
    await handle?.close();
  }
}

function invalidRecords() {
  return new Error('Refused: invalid part records.');
}

export async function writePrivateJson(file, data) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

function validRecord(record) {
  return record && typeof record.dir === 'string' && typeof record.program === 'string' &&
    typeof record.executable === 'string' && path.isAbsolute(record.executable) &&
    Array.isArray(record.args) && record.args.every(arg => typeof arg === 'string') &&
    record.env && typeof record.env === 'object' && !Array.isArray(record.env) &&
    Object.keys(record.env).length <= 20 &&
    Object.entries(record.env).every(([key, value]) => envName.test(key) && typeof value === 'string') &&
    launchId.test(record.launch) && (record.pid === null || Number.isSafeInteger(record.pid) && record.pid > 1) &&
    (record.birth === null || typeof record.birth === 'string') &&
    typeof record.paused === 'boolean' && typeof record.stopped === 'boolean' &&
    (record.failedStart === undefined || (record.failedStart === true && record.stopped)) &&
    (record.ready === undefined || typeof record.ready === 'string');
}

async function readParts(dir, runId) {
  const state = await readPrivateJson(path.join(dir, 'parts.json'), 4 * 1024 * 1024);
  if (state === undefined) return null;
  if (!state || state.version !== 1 || state.runId !== runId || !state.processes ||
    typeof state.processes !== 'object' || Array.isArray(state.processes) ||
    Object.keys(state.processes).length > 6 ||
    Object.entries(state.processes).some(([name, record]) => !partName.test(name) || !validRecord(record))) {
    throw invalidRecords();
  }
  return { ...state, processes: Object.assign(Object.create(null), state.processes) };
}

export async function withParts(runId, callback, { cleanup = false } = {}) {
  const dir = await runPath(runId);
  const lock = path.join(dir, 'parts.lock');
  try { await mkdir(lock, { mode: 0o700 }); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('Refused: another operation holds this run’s part lock.');
    throw error;
  }
  try {
    const existing = await readParts(dir, runId);
    if (!cleanup || existing) await readSeal(runId);
    const state = existing ?? { version: 1, runId, processes: Object.create(null), compose: null };
    return await callback({ runId, dir, copy: path.join(dir, 'copy'), state,
      save: () => writePrivateJson(path.join(dir, 'parts.json'), state) });
  } finally {
    // Successful cleanup removes the lock with the run, while still excluding writers.
    await rmdir(lock).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

export async function ownDirectory(base, relative, { rejectLinks = false } = {}) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) ||
    relative.split(/[\\/]/).includes('..')) throw new Error('Refused: part directory must stay inside the copy.');
  const destination = path.resolve(base, relative);
  const resolved = await realpath(destination);
  if (await realpath(base) !== base || (rejectLinks && destination !== resolved) ||
    (resolved !== base && !resolved.startsWith(base + path.sep)) || !(await lstat(resolved)).isDirectory()) {
    throw new Error('Refused: part directory must stay inside the copy.');
  }
  return resolved;
}

export async function partDirectory(dir, create = false) {
  const folder = path.join(dir, 'parts');
  if (create) await mkdir(folder, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
  return ownDirectory(dir, 'parts', { rejectLinks: true });
}

export async function workerRecord(runId, name, launch) {
  if (!partName.test(name) || !launchId.test(launch)) throw invalidRecords();
  const { dir } = await readSeal(runId);
  const record = (await readParts(dir, runId))?.processes[name];
  if (!record || record.launch !== launch) throw invalidRecords();
  return { dir, record };
}

export function statusPath(folder, name, record) {
  return path.join(folder, `${name}-${record.launch}.json`);
}

export function readPartStatus(folder, name, record) {
  return readPrivateJson(statusPath(folder, name, record), 4096);
}
