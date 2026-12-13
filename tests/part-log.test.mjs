import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { PassThrough } from 'node:stream';
import { once } from 'node:events';
import path from 'node:path';
import { project } from './helpers.mjs';
import { openPartLog, readPartLog } from '../scripts/lib/part-log.mjs';

test('part logs preserve short settings and word boundaries at capture and display, even across chunks', async t => {
  const file = path.join(await project(t), 'app.log');
  const record = {
    args: ['1', 'app.mjs', 'longword', 'a.b[5]*9'],
    env: { MODE: 'on', PORT: '47130', DB_PASSWORD: 'fixture-pass-12', API_KEY: 'few', LABEL: 'test-long' },
  };
  const ordinary = 'listening on port 47130, connection online\n1 app.mjs alongword longwords fewest 𐐀longword few𐐀';
  const input = ordinary + '\nlongword "a.b[5]*9" few fixture-pass-12 test-long\n';
  const expected = ordinary + '\n•••• "••••" •••• •••• ••••';
  const log = openPartLog(file, record);
  const stream = new PassThrough();
  log.capture(stream);
  try {
    const done = once(stream, 'end');
    for (const byte of Buffer.from(input)) stream.write(Buffer.from([byte]));
    assert.equal(await readPartLog(file, record), expected, 'a live process has not closed its log yet');
    stream.end();
    await done;
  } finally { log.close(); }
  assert.equal(await readFile(file, 'utf8'), expected + '\n');
  assert.equal(await readPartLog(file, record), expected);
  await writeFile(file, input);
  assert.equal(await readPartLog(file, record), expected);
});
