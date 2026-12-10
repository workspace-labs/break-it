import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { project, newRun } from './helpers.mjs';
import { scanServed, servedLinks } from '../scripts/lib/served.mjs';

test('served discovers only direct same-origin script and modulepreload references', () => {
  const url = new URL('http://localhost:4000/start');
  assert.deepEqual([...servedLinks(`<base href="/app/"><!-- <script src="/absent.js"></script> -->
    <link REL="stylesheet MODULEPRELOAD" href="first.js">
    <script src='second.js?x=1&amp;y=2'></script>
    <script>const fake = "<script src='/ignored.js'>"; import("./ignored.js");</script>
    <script src="http://localhost:4001/other.js"></script>
    <script src="https://example.invalid/outside.js"></script>
    <script src="http://localhost:4000/app/first.js#duplicate"></script>`, url)], [
    'http://localhost:4000/app/first.js', 'http://localhost:4000/app/second.js?x=1&y=2',
  ]);
  assert.equal(servedLinks('<base href="http://localhost:4001/"><script src="/other"></script>', url).size, 0);
});

test('served scans one bounded response at a time and keeps raw bytes and redirects out of output', async t => {
  const { id } = newRun(t, await project(t));
  const hits = [];
  const ids = Array.from({ length: 31 }, (_, index) => `<script src="/file${index}.js"></script>`).join('');
  const secret = 'sample-raster-value-93282';
  const known = '// test prefix\nconst VITE_API_KEY = "' + secret + '";';
  const app = http.createServer((request, response) => {
    hits.push(request.url);
    if (request.url === '/') response.end('<script src="/size.js"></script><script src="/redirect.js"></script>' + ids);
    else if (request.url === '/size.js') response.end('a'.repeat(10 * 1024 * 1024 + 1));
    else if (request.url === '/redirect.js') {
      response.writeHead(302, { Location: '/never.js' });
      response.end('redirect body must stay hidden');
    } else if (request.url === '/file0.js') response.end(known);
    else response.end('// ordinary asset');
  });
  await new Promise((resolve, reject) => { app.on('error', reject); app.listen(0, '127.0.0.1', resolve); });
  t.after(() => new Promise(resolve => app.close(resolve)));
  const url = `http://127.0.0.1:${app.address().port}/`;
  const output = await scanServed(id, url, []);
  assert.equal(hits.length, 31);
  assert.ok(!hits.includes('/never.js') && !hits.includes('/file28.js'));
  assert.match(output, /\/file0\.js:2  .+  .+\(\d+ chars\)/);
  assert.match(output, /Check by eye — public-prefix settings:\n\/file0\.js:2  VITE_API_KEY/);
  assert.match(output, /Checked 28 files \(\d+ bytes\); not followed: imports inside scripts, files over 10 MiB, other hosts\.$/);
  for (const raw of [secret, 'test prefix', 'redirect body', 'ordinary asset']) assert.ok(!output.includes(raw));
  await assert.rejects(scanServed(id, url, ['--jar', 'different']), /from this run/);
});
