import 'server-only';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type Db, openDb } from '@certihelp/core';

/**
 * Default DB location: <repo root>/data/certihelp.db, the same file the MCP server uses.
 * The repo root is the nearest ancestor whose package.json declares workspaces.
 */
function defaultDbPath(): string {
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

let instance: Db | undefined;

/** Lazily opened, process-wide connection. Server-only: never import from a client component. */
export function getDb(): Db {
  if (!instance) instance = openDb(process.env.CERTIHELP_DB ?? defaultDbPath());
  return instance;
}
