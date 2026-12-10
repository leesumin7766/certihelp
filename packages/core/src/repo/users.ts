import type { Db } from '../db';
import type { AuthUser } from '../schema';
import { all, get } from './util';

interface UserRow {
  id: string;
  email: string;
  name: string;
}

/** Accounts created by Better Auth (table `user`). Used by the MCP server to pick its user. */
export async function listUsers(db: Db): Promise<AuthUser[]> {
  return (await all<UserRow>(db, 'SELECT id, email, name FROM "user" ORDER BY "createdAt", id')).map((r) => ({
    id: r.id,
    email: r.email,
    name: r.name,
  }));
}

/** Case-insensitive lookup by email. */
export async function findUserByEmail(db: Db, email: string): Promise<AuthUser | null> {
  const r = await get<UserRow>(
    db,
    'SELECT id, email, name FROM "user" WHERE lower(email) = lower(?)',
    email.trim(),
  );
  return r ? { id: r.id, email: r.email, name: r.name } : null;
}

/**
 * Gives exams that have no owner (created before accounts existed) to userId.
 * The web app calls this only when the first account is created, so single-user installs keep their data.
 * Returns the number of exams claimed.
 */
export async function claimOrphanExams(db: Db, userId: string): Promise<number> {
  const res = await db.execute({ sql: 'UPDATE exams SET user_id = ? WHERE user_id IS NULL', args: [userId] });
  return Number(res.rowsAffected);
}
