import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const symlinkSkipReason = 'This system does not allow test symlinks.';

export function createSymlinkProbe(createLink = symlink) {
  let result;
  return () => result ??= (async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'break-it-symlink-probe-'));
    try {
      await writeFile(path.join(folder, 'target'), 'probe');
      try { await createLink('target', path.join(folder, 'link'), 'file'); }
      catch (error) {
        // Only a refusal of the symlink operation means unsupported. Setup,
        // cleanup and all other symlink errors must still fail the test.
        if (error.code !== 'EPERM') throw error;
        return false;
      }
      return true;
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  })();
}

// Node's test files run in separate processes. Cache one probe per worker.
const canSymlink = createSymlinkProbe();
export async function requireTestSymlinks(t) {
  if (await canSymlink()) return true;
  t.skip(symlinkSkipReason);
  return false;
}
