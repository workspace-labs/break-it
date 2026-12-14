import test from 'node:test';
import assert from 'node:assert/strict';
import { createSymlinkProbe } from './symlinks.mjs';

test('symlink probe caches a successful capability check, including concurrent callers', async () => {
  let calls = 0;
  const probe = createSymlinkProbe(async () => { calls++; });
  assert.deepEqual(await Promise.all([probe(), probe(), probe()]), [true, true, true]);
  assert.equal(calls, 1);
});

test('symlink probe caches only EPERM as a system refusal', async () => {
  let calls = 0;
  const probe = createSymlinkProbe(async () => {
    calls++;
    throw Object.assign(new Error('synthetic refusal'), { code: 'EPERM' });
  });
  assert.deepEqual(await Promise.all([probe(), probe()]), [false, false]);
  assert.equal(calls, 1);
});

for (const code of ['EIO', 'ENOENT', 'EACCES', 'EEXIST']) {
  test(`symlink probe propagates ${code} instead of skipping`, async () => {
    const error = Object.assign(new Error('synthetic failure'), { code });
    const probe = createSymlinkProbe(async () => { throw error; });
    await assert.rejects(probe(), actual => actual === error);
  });
}
