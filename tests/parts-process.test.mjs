import { requireTestSymlinks } from './symlinks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { mkdir, readFile, stat, symlink, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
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
  if (!await requireTestSymlinks(t)) return;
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
      'sh', 'bash', 'zsh', 'fish', 'cmd', 'powershell', 'pwsh',
      'env', 'nohup', 'xargs', 'exec', 'timeout', 'nice', 'setsid', 'script', 'stdbuf']) {
      await assert.rejects(startProcess(context, 'app', { ...base, program }), /system-control programs/);
    }
    await assert.rejects(startProcess(context, 'badenv', { ...base, env: { 'bad-name': 'masked' } }), /invalid.*environment/);
    await assert.rejects(startProcess(context, 'manye', { ...base,
      env: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`ENV_${i}`, 'masked'])) }), /invalid.*environment/);
    assert.deepEqual(Object.keys(context.state.processes), []);
  });
});

test('part start refuses a shell launched through env', posix, async t => {
  const { id } = await fixture(t);
  const result = cli('part', id, 'start', 'w', '--dir', '.', '--', 'env', 'sh', '-c', 'exit 37');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /system-control programs/);
  assert.equal(cli('part', id, 'list').stdout, '');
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
    assert.equal((await startProcess(context, 'app', { ...base, args, env })).status, 'exited');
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

test('part log masks embedded passwords even across writes and keeps ordinary settings readable', posix, async t => {
  const { id, run } = await fixture(t, `
    const value = process.env.DB_PASSWORD;
    console.log('listening on port', process.env.PORT + ', connection online');
    console.log('key_' + value, value + 'xyz', 'X' + value, 'https://example.invalid/p/' + value + '/q');
    process.stdout.write('split_' + value.slice(0, 9));
    setTimeout(() => console.log(value.slice(9) + '0'), 25);
  `);
  const password = 'fixture-long-pass-12';
  assert.equal(password.length, 20);
  partCommand(id, 'start', 'app', '--dir', '.', '--env', 'DB_PASSWORD=' + password,
    '--env', 'MODE=on', '--env', 'PORT=47130', '--', 'node', 'app.mjs');
  const expected = 'listening on port 47130, connection online\n' +
    'key_•••• ••••xyz X•••• https://example.invalid/p/••••/q\nsplit_••••0\n';
  assert.equal(partCommand(id, 'log', 'app'), expected);
  await run(async context => {
    assert.equal(await readFile(path.join(context.dir, 'parts', 'app.log'), 'utf8'), expected);
  });
});

test('failed starts free slots and still cap logs on disk and in output', posix, async t => {
  const { run } = await fixture(t, `process.stdout.write(('log line\\n').repeat(620_000));`);
  await run(async context => {
    for (let i = 0; i < 6; i++) assert.equal((await startProcess(context, `app-${i}`, base)).status, 'exited');
    const log = path.join(context.dir, 'parts', 'app-0.log');
    assert.equal((await stat(log)).size, 5 * 1024 * 1024);
    const output = await processLog(context, 'app-0');
    assert.match(output, /log line/);
    assert.match(output, /\(log capped\)/);
    assert.ok(Buffer.byteLength(output) <= 4096);
    assert.ok(output.split('\n').length <= 41);
    assert.equal((await startProcess(context, 'extra', base)).status, 'exited');
    assert.equal(Object.keys(context.state.processes).length, 6);
  });
});

function partCommand(id, ...args) {
  const result = cli('part', id, ...args);
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return result.stdout;
}

test('two failed starts and two crashes can recover in one run, even at six parts', posix, async t => {
  const { id, run } = await fixture(t, `
    import { existsSync, unlinkSync } from 'node:fs';
    if (process.argv[2] !== 'fixture' || process.env.MODE !== 'on') process.exit(27);
    setInterval(() => {
      if (process.argv[3] === 'api' && existsSync('crash')) {
        unlinkSync('crash');
        process.exit(19);
      }
    }, 20);
  `);
  for (const name of ['api', 'old']) {
    assert.match(partCommand(id, 'start', name, '--dir', '.', '--', 'node', 'app.mjs'), /exited at start \(code 27\)/);
  }
  const names = ['api', 'db', 'front', 'app-1', 'app-2', 'app-3'];
  for (const name of names) {
    assert.match(partCommand(id, 'start', name, '--dir', '.', '--env', 'MODE=on', '--', 'node', 'app.mjs',
      'fixture', name), /started \(pid/);
  }
  assert.match(cli('part', id, 'start', 'api', '--dir', '.', '--', 'node', 'app.mjs').stderr, /already in use/);
  assert.match(cli('part', id, 'start', 'extra', '--dir', '.', '--', 'node', 'app.mjs').stderr, /at most six/);
  assert.match(cli('part', id, 'restart', 'api').stderr, /stopped or exited/);
  assert.match(cli('part', id, 'restart', 'missing').stderr, /not recorded/);
  assert.notEqual(cli('part', id, 'restart', 'api', '--', 'node', 'other.mjs').status, 0);
  for (let i = 0; i < 2; i++) {
    await run(async context => {
      await writeFile(path.join(context.copy, 'crash'), '');
      const end = Date.now() + 3000;
      while ((await processInfo(context, 'api')).status !== 'exited' && Date.now() < end) await delay(40);
      assert.equal((await processInfo(context, 'api')).code, 19);
    });
    assert.match(partCommand(id, 'restart', 'api'), /api started \(pid/);
  }
  const list = partCommand(id, 'list');
  assert.deepEqual(list.trim().split('\n').map(row => row.split(' ')[0]).sort(), names.sort());
  for (const row of list.trim().split('\n')) assert.match(row, /process running/);
});

test('restart of a stopped part rechecks its recorded directory and program', posix, async t => {
  if (!await requireTestSymlinks(t)) return;
  const { id, run } = await fixture(t);
  const outside = await project(t);
  const folder = await run(async context => {
    const dir = path.join(context.copy, 'inside');
    await fs.copyFile(path.join(context.copy, 'app.mjs'), path.join(dir, 'app.mjs'));
    return dir;
  });
  partCommand(id, 'start', 'api', '--dir', 'inside', '--', 'node', 'app.mjs');
  partCommand(id, 'stop', 'api');
  assert.match(partCommand(id, 'restart', 'api'), /api started \(pid/);
  partCommand(id, 'stop', 'api');
  await run(async context => {
    const record = context.state.processes.api;
    record.program = 'env';
    await assert.rejects(restartProcess(context, 'api'), /system-control programs/);
    record.program = 'node';
    record.executable += '.different';
    await assert.rejects(restartProcess(context, 'api'), /executable changed/);
  });
  await fs.rename(folder, folder + '-moved');
  await symlink(outside, folder);
  assert.match(cli('part', id, 'restart', 'api').stderr, /directory must stay inside/);
});

test('a process that exits at its first readiness probe frees its name', posix, async t => {
  const { id } = await fixture(t, `
    import http from 'node:http';
    http.createServer((_req, res) => {
      if (process.env.MODE === 'early') process.exit(42);
      res.end('ready');
    }).listen(Number(process.env.PORT), '127.0.0.1');
  `);
  const reservation = net.createServer();
  await new Promise((resolve, reject) => reservation.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const start = mode => partCommand(id, 'start', 'api', '--dir', '.', '--env', `PORT=${port}`,
    '--env', `MODE=${mode}`, '--ready', `http://127.0.0.1:${port}/`, '--', 'node', 'app.mjs');
  assert.match(start('early'), /exited at start \(code 42\)/);
  assert.match(start('normal'), /ready after/);
  partCommand(id, 'stop', 'api');
  assert.match(partCommand(id, 'restart', 'api'), /ready after/);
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

test('lost supervisor shows the app PID, refuses actions and permits cleanup after manual stop', posix, async t => {
  const source = await project(t);
  await writeFile(path.join(source, 'app.mjs'), `
    import { existsSync, writeFileSync } from 'node:fs';
    process.on('SIGTERM', () => writeFileSync('signalled', 'yes'));
    setInterval(() => { if (existsSync('finish')) process.exit(0); }, 25);
    setTimeout(() => process.exit(0), 30000);
  `);
  const id = await copyProject(source);
  let copy;
  let appPid;
  try {
    await withParts(id, async context => {
      copy = context.copy;
      const started = await startProcess(context, 'api', base);
      assert.equal(started.status, 'running');
      appPid = started.pid;
      // Simulate losing just this test's supervisor. The app remains alive.
      process.kill(context.state.processes.api.pid, 'SIGKILL');
    });
    assert.equal(partCommand(id, 'list').trim(),
      `api process unverified — supervisor gone; app pid ${appPid} may still run`);
    assert.notEqual(cli('part', id, 'restart', 'api').status, 0);
    const stopped = cli('part', id, 'stop', 'api');
    assert.notEqual(stopped.status, 0);
    assert.ok(stopped.stderr.includes('supervisor gone; app pid ' + appPid + ' may still run'), stopped.stderr);
    assert.match(stopped.stderr, /stop it yourself and run cleanup again/);
    const refused = cli('cleanup', id);
    assert.notEqual(refused.status, 0);
    assert.ok(refused.stderr.includes(`api — supervisor gone; app pid ${appPid} may still run`), refused.stderr);
    assert.match(refused.stderr, /stop it yourself and run cleanup again/);
    assert.equal(process.kill(appPid, 0), true, 'app still alive');
    await assert.rejects(stat(path.join(copy, 'signalled')), { code: 'ENOENT' });
  } finally {
    if (copy) await writeFile(path.join(copy, 'finish'), '');
    const end = Date.now() + 3000;
    let cleaned;
    do {
      await delay(50);
      cleaned = cli('cleanup', id);
    } while (cleaned.status !== 0 && Date.now() < end);
    assert.equal(cleaned.status, 0, cleaned.stderr);
    assert.match(cleaned.stdout, /Receipt file:/);
    assert.equal(cli('cleanup', id).status, 0);
  }
});
