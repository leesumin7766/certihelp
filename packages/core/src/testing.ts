// Test helpers shared with other workspaces (MCP tests). Not re-exported from the package index.
import type { Db } from './db';
import { nowIso } from './repo/util';

/** Inserts a Better Auth `user` row directly (no password, no session) and returns its id. */
export async function createTestUser(db: Db, email: string, name = 'Test User'): Promise<string> {
  const id = `user-${email.replace(/[^a-z0-9]/gi, '')}-${Math.random().toString(36).slice(2, 8)}`;
  const now = nowIso();
  await db.execute({
    sql: 'INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, 0, ?, ?)',
    args: [id, name, email, now, now],
  });
  return id;
}
