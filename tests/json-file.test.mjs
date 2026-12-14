import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cli, jsonFile, newRun, project, root } from './helpers.mjs';

function command(args, nodeArgs = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...nodeArgs, path.join(root, 'scripts/break-it.mjs'), ...args]);
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', status => resolve({ status, stdout, stderr }));
  });
}

async function server(t, handler) {
  let connections = 0;
  const sockets = new Set();
  const app = http.createServer(handler);
  app.on('connection', socket => {
    connections++;
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  await new Promise((resolve, reject) => {
    app.once('error', reject);
    app.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => app.close(resolve));
  });
  return { url: `http://127.0.0.1:${app.address().port}`, connections: () => connections };
}

function argsFor(name, id, url) {
  if (name === 'net') return ['net', id, 'leave', 'POST', `${url}/body`, '--probe', `${url}/health`];
  if (name === 'sessions') return ['sessions', id, 'POST', `${url}/body`, '--field', 'token', '--count', '2'];
  if (name === 'load') return ['load', 'POST', `${url}/body`, '--requests', '2', '--concurrency', '1', '--duration', '3'];
  return ['send', 'POST', `${url}/body`];
}

function refused(result, pattern) {
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, pattern);
  assert.match(result.stderr, /^Refused: [^\r\n]+\r?\n$/);
  assert.doesNotMatch(result.stderr, /\n\s+at |synthetic-private-body/);
}

for (const name of ['send', 'net', 'load', 'sessions']) {
  test(`${name} --json-file refuses oversized, missing, conflicting and malformed inputs before any connection`, async t => {
    const run = newRun(t, await project(t));
    const app = await server(t, (req, res) => res.end('unexpected'));
    const small = await jsonFile(t, '{"user":"A","password":"synthetic-private-body"}');
    const over = await jsonFile(t, 'a'.repeat(65537));
    const utf8Over = await jsonFile(t, 'é'.repeat(32769));
    const invalidUtf8 = await jsonFile(t, Buffer.from([0xff]));
    const cases = [
      [['--json-file', over], /64 KiB/],
      [['--json-file', utf8Over], /64 KiB/],
      [['--json-file', small + '.missing'], /--json-file.*read/],
      [['--json-file', path.dirname(small)], /--json-file.*(?:read|file)/],
      [['--json-file', invalidUtf8], /UTF-8/],
      [['--json', '{}', '--json-file', small], /cannot be combined/],
      [['--json-file', small, '--json', '{}'], /cannot be combined/],
      [['--json-file', small, '--json-file', small], /^Refused:/],
      [['--json-file'], /^Refused:/],
      [['--json-file', ''], /--json-file/],
      [['--jsonFile', small], /^Refused:/],
    ];
    if (name === 'sessions') cases.push([['--json-file', await jsonFile(t, '{broken')], /JSON login body/]);
    if (name === 'net') cases.push([['--json-file', small, '--file', 'normal.png'], /cannot be combined/]);
    for (const [flags, pattern] of cases) {
      refused(await command([...argsFor(name, run.id, app.url), ...flags]), pattern);
    }
    assert.equal(app.connections(), 0, 'not even a health probe or empty connection');
  });

  test(`${name} --json-file sends exactly 65536 UTF-8 bytes and reads the file only once`, async t => {
    const run = newRun(t, await project(t));
    const envelope = '{"user":"A","padding":""}';
    const space = 65536 - Buffer.byteLength(envelope);
    const body = envelope.replace('""', JSON.stringify('é'.repeat(Math.floor(space / 2)) + ' '.repeat(space % 2)));
    assert.equal(Buffer.byteLength(body), 65536);
    const file = await jsonFile(t, body);
    const received = [];
    const app = await server(t, async (req, res) => {
      if (req.url === '/health') { res.end('healthy'); return; }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      received.push({ body: Buffer.concat(chunks), type: req.headers['content-type'], length: req.headers['content-length'] });
      // Later requests must reuse the preflight body, even after its file changes.
      if (received.length === 1) await writeFile(file, 'x'.repeat(65537));
      res.end(JSON.stringify({ token: `synthetic-session-${received.length}` }));
    });
    const result = await command([...argsFor(name, run.id, app.url), '--json-file', file]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(received.length, name === 'load' ? 3 : name === 'sessions' ? 2 : 1);
    for (const request of received) {
      assert.deepEqual(request.body, Buffer.from(body));
      assert.equal(request.body.length, 65536);
      assert.equal(request.type, 'application/json');
      assert.equal(request.length, '65536');
    }
  });
}

test('send --json-file preserves empty bodies, broken JSON and UTF-8 BOM/newline bytes', async t => {
  const seen = [];
  const app = await server(t, async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    seen.push(Buffer.concat(chunks));
    res.end('ok');
  });
  const bodies = ['', '{broken JSON', '\uFEFFé\r\n'];
  for (const body of bodies) {
    const result = await command(['send', 'POST', app.url, '--json-file', await jsonFile(t, body)]);
    assert.equal(result.status, 0, result.stderr);
  }
  assert.deepEqual(seen, bodies.map(body => Buffer.from(body)));
});

test('net --json-file keeps short-body and broken-request refusals before all probes', async t => {
  const run = newRun(t, await project(t));
  const app = await server(t, (req, res) => res.end('unexpected'));
  for (const kind of ['short', 'garbage', 'bad-header', 'huge-header', 'two-lengths']) {
    const body = kind === 'short' ? '1234567890' : '{"text":"local control"}';
    refused(await command(['net', run.id, kind, 'POST', app.url, '--probe', app.url + '/health',
      '--json-file', await jsonFile(t, body)]), kind === 'short' ? /more than 10 bytes/ : /body/);
  }
  assert.equal(app.connections(), 0);
});

test('an unreadable --json-file produces one plain CLI refusal before any connection', async t => {
  const file = await jsonFile(t, 'synthetic-private-body');
  const preload = path.join(await project(t), 'deny-read.cjs');
  // Deterministic access-denied fault: chmod does not revoke reads on Windows.
  await writeFile(preload, `const fs = require('node:fs/promises');
const { syncBuiltinESMExports } = require('node:module');
const original = fs.open;
fs.open = async (file, ...args) => {
  if (file === ${JSON.stringify(file)}) throw Object.assign(new Error('synthetic access denial'), { code: 'EACCES' });
  return original(file, ...args);
};
syncBuiltinESMExports();
`);
  const app = await server(t, (req, res) => res.end('unexpected'));
  refused(await command(['send', 'POST', app.url, '--json-file', file], ['--require', preload]), /--json-file could not be read/);
  assert.equal(app.connections(), 0);
});

test('upload retains its generated --file input and rejects raw JSON body options', async t => {
  const run = newRun(t, await project(t));
  const app = await server(t, (req, res) => res.end('unexpected'));
  const file = await jsonFile(t, '{}');
  for (const flags of [['--json', '{}'], ['--json-file', file]]) {
    refused(await command(['upload', run.id, 'POST', app.url, '--file', 'normal.png', ...flags]), /^Refused:/);
  }
  assert.equal(app.connections(), 0);
  assert.match(cli().stderr, /--json-file <path>/);
});
