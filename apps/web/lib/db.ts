import 'server-only';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type Db, getDbConfig as resolveDbConfig, openDb } from '@certihelp/core';

/**
 * Fallback DB file when CERTIHELP_DB_URL / TURSO_DATABASE_URL / CERTIHELP_DB are not set:
 * <repo root>/data/certihelp.db, the same file the MCP server uses by default.
 * The repo root is the nearest ancestor whose package.json declares workspaces.
 * (Computed here, not in core: once Next.js bundles core, import.meta.url no longer points at the repo.)
 */
function defaultDbFile(): string {
  let dir = process.cwd();
  for (;;) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg) && JSON.parse(readFileSync(pkg, 'utf8')).workspaces) {
      return join(dir, 'data', 'certihelp.db');
    }
    const parent = dirname(dir);
    if (parent === dir) return join(process.cwd(), '..', '..', 'data', 'certihelp.db');
    dir = parent;
  }
}

/** URL and auth token for this app's database, resolved the same way as getDb(). */
export function getDbConfig(): { url: string; authToken?: string } {
  return resolveDbConfig({ defaultFile: defaultDbFile() });
}

const cache = globalThis as typeof globalThis & { __certihelpDb?: Promise<Db> };

/**
 * Process-wide connection, opened on first use. Cached on globalThis so dev hot reloads reuse it.
 * Server-only: never import from a client component.
 */
export function getDb(): Promise<Db> {
  if (!cache.__certihelpDb) {
    cache.__certihelpDb = openDb({ defaultFile: defaultDbFile() }).catch((err) => {
      cache.__certihelpDb = undefined; // allow a retry after a failed open
      throw err;
    });
  }
  return cache.__certihelpDb;
}
