// Deletes the E2E database before the web server starts. Must run before the server opens the file,
// because each Next.js worker keeps its own SQLite handle.
import { rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const db = fileURLToPath(new URL('../.e2e/certihelp-e2e.db', import.meta.url));
mkdirSync(fileURLToPath(new URL('../.e2e', import.meta.url)), { recursive: true });
for (const suffix of ['', '-wal', '-shm']) rmSync(db + suffix, { force: true });
