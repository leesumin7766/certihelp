import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openDb, type Db } from '../src/index';

let dir: string | undefined;

// Each test process gets one temp directory; it is removed when the process exits.
process.on('exit', () => {
  if (dir) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // best effort: a still-open file on Windows is cleaned up by the OS later
    }
  }
});

/**
 * Fresh database in a temp FILE (not :memory:), so tests exercise the same storage path as the app
 * (WAL, busy_timeout, real transactions). Migrations are applied.
 */
export async function createTestDb(): Promise<Db> {
  dir ??= mkdtempSync(join(tmpdir(), 'certihelp-core-test-'));
  const file = join(dir, `${randomUUID()}.db`).replace(/\\/g, '/');
  return openDb({ url: `file:${file}` });
}
