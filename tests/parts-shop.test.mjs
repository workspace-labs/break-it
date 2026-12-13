import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cli, root } from './helpers.mjs';

function command(...args) {
  const result = cli(...args);
  assert.equal(result.status, 0, result.stderr || String(result.error ?? ''));
  return result.stdout.trim();
}

async function ports() {
  const reservations = Array.from({ length: 3 }, () => net.createServer());
  try {
    await Promise.all(reservations.map(server => new Promise((resolve, reject) => {
      server.on('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    })));
    return reservations.map(server => server.address().port);
  } finally {
    await Promise.all(reservations.map(server => new Promise(resolve => server.close(resolve))));
  }
}

async function shop(t, repaired) {
  const source = await mkdtemp(path.join(tmpdir(), 'break-it-resilience-shop-'));
  await cp(path.join(root, 'examples/shop-app'), source, { recursive: true });
  let id;
  t.after(async () => {
    if (id) {
      command('cleanup', id);
      command('cleanup', id);
    }
    await rm(source, { recursive: true });
  });
  if (repaired) {
    for (const [file, names] of [
      ['server.mjs', ['survivesDatabaseLoss', 'freshStock', 'wishlistRoute']],
      ['front.mjs', ['survivesBackendLoss', 'proxyTimeout']],
    ]) {
      const target = path.join(source, file);
      let text = await readFile(target, 'utf8');
      for (const name of names) {
        assert.ok(text.includes(`const ${name} = false;`));
        text = text.replace(`const ${name} = false;`, `const ${name} = true;`);
      }
      await writeFile(target, text);
    }
    const stock = path.join(source, 'stock-db.mjs');
    await writeFile(stock, (await readFile(stock, 'utf8')).replace(/\|\| '[a-z0-9]+'/, "|| ''"));
    const client = path.join(source, 'public/app.js');
    await writeFile(client, (await readFile(client, 'utf8')).replace(/^const VITE_API_KEY[^\n]+\n/, ''));
  }
  id = command('copy', source);
  const [dbPort, backendPort, frontPort] = await ports();
  const origin = port => `http://127.0.0.1:${port}`;
  const backend = origin(backendPort);
  const front = origin(frontPort);
  const password = 'synthetic-9-stock-only';
  const start = (name, port, url, file, env = []) => {
    const pairs = env.flatMap(entry => ['--env', entry]);
    const result = command('part', id, 'start', name, '--dir', '.', '--env', `PORT=${port}`, ...pairs,
      '--ready', url, '--', 'node', file);
    assert.match(result, /\nready after \d/);
    assert.ok(!result.includes(password));
  };
  start('db', dbPort, origin(dbPort) + '/stock', 'stock-db.mjs', [`STOCK_DB_PASSWORD=${password}`]);
  start('backend', backendPort, backend + '/catalog', 'server.mjs',
    [`STOCK_DB_PASSWORD=${password}`, `STOCK_DB_URL=${origin(dbPort)}`]);
  start('front', frontPort, front + '/', 'front.mjs', [`BACKEND_URL=${backend}`]);
  const send = (method, url, ...args) => command('send', method, url, ...args);
  const fail = (name, kind, url, ...args) =>
    command('fail', id, name, kind, '--probe', url, '--for', '1', '--recover', '2', ...args);
  return { id, send, fail, backend, front, cleanup: async () => {
    const runFolder = path.join(tmpdir(), 'break-it', id);
    command('cleanup', id);
    await assert.rejects(lstat(runFolder), { code: 'ENOENT' });
    command('cleanup', id);
    id = undefined;
  } };
}

test('shop resilience fixtures show stale stock, missing route and lost process dependencies', {
  skip: process.platform === 'win32',
}, async t => {
  const app = await shop(t, false);
  assert.match(command('scan', app.id), /Weak or default values \(C07\):\nstock-db\.mjs:\d+ .*fallback in code/);
  assert.match(command('served', app.id, app.front), /\/app\.js:\d+  VITE_API_KEY/);
  assert.match(app.send('GET', app.front + '/api/stock'), /"notebook":12/);
  assert.match(app.send('POST', app.backend + '/login', '--json', '{"user":"A","password":"example-a"}', '--jar', app.id), /Status: 200/);
  assert.match(app.send('PUT', app.backend + '/stock/notebook', '--json', '{"count":18}', '--jar', app.id), /Status: 200/);
  assert.match(app.send('GET', app.front + '/api/stock'), /"notebook":12/);
  assert.match(app.send('GET', app.backend + '/wishlist', '--jar', app.id), /Status: 404/);
  assert.match(app.fail('backend', 'hang', app.front + '/api/stock', '--wait', '1'), /no answer within 1 s/);
  assert.match(app.fail('backend', 'stop', app.front + '/api/stock', '--wait', '1'), /front EXITED/);
  assert.match(app.fail('db', 'stop', app.backend + '/stock?refresh=1', '--wait', '1'), /backend EXITED/);
  await app.cleanup();
});

test('repaired shop resilience fixtures recover and serve updated data', { skip: process.platform === 'win32' }, async t => {
  const app = await shop(t, true);
  assert.doesNotMatch(command('scan', app.id), /Weak or default values \(C07\):/);
  const coverage = command('served', app.id, app.front);
  assert.match(coverage, /Checked 1 files/);
  assert.match(coverage, /found 1, checked 1$/);
  assert.match(app.send('GET', app.front + '/api/stock'), /"notebook":12/);
  assert.match(app.send('POST', app.backend + '/login', '--json', '{"user":"A","password":"example-a"}', '--jar', app.id), /Status: 200/);
  assert.match(app.send('PUT', app.backend + '/stock/notebook', '--json', '{"count":18}', '--jar', app.id), /Status: 200/);
  assert.match(app.send('GET', app.front + '/api/stock'), /"notebook":18/);
  assert.match(app.send('GET', app.front + '/api/wishlist'), /Status: 200/);
  const hung = app.fail('backend', 'hang', app.front + '/api/stock', '--wait', '5', '--queue', '1');
  assert.match(hung, /Status: 504/);
  assert.match(hung, /after: answered 200/);
  const stopped = app.fail('backend', 'stop', app.front + '/api/stock', '--wait', '1');
  assert.match(stopped, /Status: 502/);
  assert.match(stopped, /after: answered 200/);
  const db = app.fail('db', 'stop', app.backend + '/stock?refresh=1', '--wait', '1');
  assert.match(db, /Status: 503/);
  assert.match(db, /after: answered 200/);
  for (const line of command('part', app.id, 'list').split('\n')) assert.match(line, / process running /);
  await app.cleanup();
});
