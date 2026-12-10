import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { mkdir, readFile, stat, symlink, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { cli, project } from './helpers.mjs';
import { copyProject } from '../scripts/lib/copy.mjs';
import { removeRun } from '../scripts/lib/cleanup.mjs';
import { processInfo, processLog, restartProcess, signalProcess, startProcess, stopAllProcesses,
  stopProcess, withParts } from '../scripts/lib/parts.mjs';
import { readPartStatus, statusPath, writePrivateJson } from '../scripts/lib/part-records.mjs';

const psPath = process.platform === 'darwin' ? '/bin/ps' : '/usr/bin/ps';
const available = ['darwin', 'linux'].includes(process.platform) &&
  spawnSync(psPath, ['-o', 'lstart=', '-p', String(process.pid)]).status === 0;
const posix = { skip: available ? false : 'run-owned process group metadata is unavailable' };
const base = { dir: '.', program: 'node', args: ['app.mjs'], env: {} };

test('owned status reads survive atomic replacement of an already opened record', { skip: process.platform === 'win32' }, async t => {
  const dir = await project(t);
  const record = { launch: '11111111-1111-1111-1111-111111111111' };
  const file = statusPath(dir, 'app', record);
  await writePrivateJson(file, { exited: false });
  const open = fs.open;
  let replaced = false;
  fs.open = async (name, ...args) => {
    const handle = await open(name, ...args);
    if (name === file && !replaced) {
      replaced = true;
      await writePrivateJson(file, { exited: true });
      assert.equal((await handle.stat()).nlink, 0);
    }
    return handle;
  };
  syncBuiltinESMExports();
  try {
    assert.deepEqual(await readPartStatus(dir, 'app', record), { exited: false });
    assert.deepEqual(await readPartStatus(dir, 'app', record), { exited: true });
  } finally {
    fs.open = open;
    syncBuiltinESMExports();
  }
  assert.ok(replaced, 'published replacement happened between open and stat');
  await fs.link(file, path.join(dir, 'shared.json'));
  await assert.rejects(readPartStatus(dir, 'app', record), /invalid part records/);
});

async function fixture(t, app = 'setInterval(() => {}, 1000);\n') {
  const source = await project(t);
  await writeFile(path.join(source, 'app.mjs'), app);
  await mkdir(path.join(source, 'inside'));
  const id = await copyProject(source);
  t.after(async () => {
    await withParts(id, async context => {
      assert.deepEqual(await stopAllProcesses(context), [], 'the fixture owns and cleans all its process groups');
      await removeRun(id);
    });
  });
  return { id, run: (callback) => withParts(id, callback) };
}

test('part start refuses outside and linked directories, invalid names, and system programs', posix, async t => {
  const { run } = await fixture(t);
  await run(async context => {
    await symlink('inside', path.join(context.copy, 'link'));
    for (const dir of ['../', '/tmp', 'link']) {
      await assert.rejects(startProcess(context, 'app', { ...base, dir }), /directory must stay inside/);
    }
    for (const name of ['A', 'a b', '_app', 'a'.repeat(33)]) {
      await assert.rejects(startProcess(context, name, base), /invalid part name/);
    }
    for (const program of ['sudo', 'su', 'doas', 'docker', 'kill', 'pkill', 'killall', 'rm',
      'sh', 'bash', 'zsh', 'fish', 'cmd', 'powershell', 'pwsh']) {
      await assert.rejects(startProcess(context, 'app', { ...base, program }), /system-control programs/);
    }
    await assert.rejects(startProcess(context, 'badenv', { ...base, env: { 'bad-name': 'masked' } }), /invalid.*environment/);
    await assert.rejects(startProcess(context, 'manye', { ...base,
      env: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`ENV_${i}`, 'masked'])) }), /invalid.*environment/);
    assert.deepEqual(Object.keys(context.state.processes), []);
  });
});

test('parts retain the first exit code and never print a supplied argument or environment value', posix, async t => {
  const { run } = await fixture(t, `
    console.log('fixture-output');
    console.log(process.argv[2]);
    process.stdout.write(process.env.PART_SECRET.slice(0, 7));
    setTimeout(() => {
      process.stdout.write(process.env.PART_SECRET.slice(7) + '\\n');
      process.exitCode = 12;
    }, 25);
  `);
  await run(async context => {
    const args = ['app.mjs', 'fixture-explicit-argument-only'];
    const env = { PART_SECRET: 'fixture-split-secret-only' };
    const result = await startProcess(context, 'app', { ...base, args, env });
    assert.equal(result.status, 'exited');
    assert.equal(result.code, 12);
    assert.equal(result.argCount, 2);
    assert.doesNotMatch(JSON.stringify(result), /fixture-explicit|fixture-split/);
    const output = await processLog(context, 'app');
    assert.match(output, /fixture-output/);
    assert.doesNotMatch(output, /fixture-explicit|fixture-split/);
    const rawLog = await readFile(path.join(context.dir, 'parts', 'app.log'), 'utf8');
    assert.doesNotMatch(rawLog, /fixture-explicit|fixture-split/);
    const record = await stat(path.join(context.dir, 'parts.json'));
    assert.equal(record.mode & 0o077, 0);
    await assert.rejects(startProcess(context, 'app', base), /already in use/);
  });
  await run(async context => assert.equal((await processInfo(context, 'app')).code, 12));
});

test('part CLI reports early exit and masks the tool inputs and app log', posix, async t => {
  const { id } = await fixture(t, `
    console.log(process.argv[2], process.env.FIXTURE_VALUE);
    process.exitCode = 27;
  `);
  const argument = 'fixture-cli-argument-only';
  const environment = 'fixture-cli-environment-only';
  const started = cli('part', id, 'start', 'app', '--dir', '.', '--env', `FIXTURE_VALUE=${environment}`,
    '--', 'node', 'app.mjs', argument);
  assert.equal(started.status, 0, started.stderr);
  assert.match(started.stdout, /^part app exited at start \(code 27\); see part log\n$/);
  const logged = cli('part', id, 'log', 'app');
  assert.equal(logged.status, 0, logged.stderr);
  assert.match(logged.stdout, /••••/);
  for (const value of [argument, environment]) assert.ok(!(logged.stdout + logged.stderr + started.stdout + started.stderr).includes(value));
});

test('parts enforce the six-part ceiling and cap logs on disk and in output', posix, async t => {
  const { run } = await fixture(t, `process.stdout.write(('log line\\n').repeat(620_000));`);
  await run(async context => {
    for (let i = 0; i < 6; i++) assert.equal((await startProcess(context, `app-${i}`, base)).status, 'exited');
    await assert.rejects(startProcess(context, 'extra', base), /at most six/);
    const log = path.join(context.dir, 'parts', 'app-0.log');
    assert.equal((await stat(log)).size, 5 * 1024 * 1024);
    const output = await processLog(context, 'app-0');
    assert.match(output, /log line/);
    assert.match(output, /\(log capped\)/);
    assert.ok(Buffer.byteLength(output) <= 4096);
    assert.ok(output.split('\n').length <= 41);
  });
});

test('pause, resume, stop, and restart only affect the recorded group across registry opens', posix, async t => {
  const { id, run } = await fixture(t, `
    import { spawn } from 'node:child_process';
    spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    setInterval(() => {}, 1000);
  `);
  let original;
  await run(async context => {
    const started = await startProcess(context, 'app', base);
    assert.equal(started.status, 'running');
    original = context.state.processes.app.pid;
    assert.notEqual(started.pid, original);
    await assert.rejects(withParts(id, async () => {}), /another operation/);
  });
  const members = () => spawnSync(psPath, ['-ax', '-o', 'pgid=,stat='], { encoding: 'utf8' }).stdout
    .split('\n').filter(row => row.trim().split(/\s+/)[0] === String(original) && !/\sZ/.test(row));
  assert.ok(members().length >= 3, 'worker, fixture and its child share one group');
  await run(async context => {
    const record = context.state.processes.app;
    const birth = record.birth;
    record.birth = 'Wed Jan 1 00:00:00 1970';
    await context.save();
    try {
      await assert.rejects(signalProcess(context, 'app', 'SIGSTOP'), /part is not running/);
      assert.ok(members().every(row => !/\sT/.test(row)));
    } finally {
      record.birth = birth;
      await context.save();
    }
    await signalProcess(context, 'app', 'SIGSTOP');
    assert.equal((await processInfo(context, 'app')).status, 'paused');
  });
  await delay(30);
  assert.ok(members().every(row => /\sT/.test(row)));
  await run(async context => {
    await signalProcess(context, 'app', 'SIGCONT');
    assert.equal((await processInfo(context, 'app')).status, 'running');
    await stopProcess(context, 'app');
  });
  assert.deepEqual(members(), []);
  await run(async context => {
    assert.equal((await restartProcess(context, 'app')).status, 'running');
    assert.notEqual(context.state.processes.app.pid, original);
  });
});

test('cleanup keeps the run and names a group it cannot verify', posix, async t => {
  const { id, run } = await fixture(t);
  let birth;
  let registry;
  await run(async context => {
    await startProcess(context, 'app', base);
    const record = context.state.processes.app;
    birth = record.birth;
    registry = path.join(context.dir, 'parts.json');
    record.birth = 'Wed Jan 1 00:00:00 1970';
    await context.save();
  });
  try {
    const refused = cli('cleanup', id);
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /could not stop parts.*app/);
    assert.equal(JSON.parse(await readFile(registry, 'utf8')).processes.app.birth, 'Wed Jan 1 00:00:00 1970');
  } finally {
    await run(async context => {
      context.state.processes.app.birth = birth;
      await context.save();
      assert.equal((await processInfo(context, 'app')).status, 'running');
    });
  }
});
