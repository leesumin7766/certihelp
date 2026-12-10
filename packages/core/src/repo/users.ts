import { type Db, withTx } from '../db';
import type { AuthUser } from '../schema';
import { all, get } from './util';

/** Better Auth admin plugin roles (`user.role`). Migration v6 gives every existing account 'user'. */
export type UserRole = 'user' | 'admin';

/** One row of the admin page: account data plus counts only (never another user's exam contents). */
export interface UserWithStats {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
  examCount: number;
  questionCount: number;
  attemptCount: number;
}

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

/** The role of an account, or null when no such account exists. Read from the database on every call. */
export async function getUserRole(db: Db, userId: string): Promise<UserRole | null> {
  const r = await get<{ role: string | null }>(db, 'SELECT role FROM "user" WHERE id = ?', userId);
  if (!r) return null;
  return r.role === 'admin' ? 'admin' : 'user';
}

/** How many accounts are admins. The web app keeps at least one. */
export async function countAdmins(db: Db): Promise<number> {
  const r = await get<{ n: number }>(db, "SELECT COUNT(*) AS n FROM \"user\" WHERE role = 'admin'");
  return Number(r?.n ?? 0);
}

/**
 * Every account with counts of the exams, questions and attempts it owns. Counts only: the admin page never shows
 * another user's exam contents.
 */
export async function listUsersWithStats(db: Db): Promise<UserWithStats[]> {
  const rows = await all<{
    id: string;
    email: string;
    name: string;
    role: string | null;
    createdAt: string;
    examCount: number;
    questionCount: number;
    attemptCount: number;
  }>(
    db,
    `SELECT u.id, u.email, u.name, u.role, u."createdAt" AS createdAt,
       (SELECT COUNT(*) FROM exams e WHERE e.user_id = u.id) AS examCount,
       (SELECT COUNT(*) FROM questions q JOIN exams e ON e.id = q.exam_id WHERE e.user_id = u.id) AS questionCount,
       (SELECT COUNT(*) FROM attempts a JOIN exams e ON e.id = a.exam_id WHERE e.user_id = u.id) AS attemptCount
     FROM "user" u
     ORDER BY u."createdAt", u.id`,
  );
  return rows.map((r) => ({
    id: r.id,
    email: r.email,
    name: r.name,
    role: r.role === 'admin' ? 'admin' : 'user',
    createdAt: String(r.createdAt),
    examCount: Number(r.examCount),
    questionCount: Number(r.questionCount),
    attemptCount: Number(r.attemptCount),
  }));
}

/**
 * Deletes every row of the user's data: exams and everything under them (materials, chunks, FTS index rows,
 * questions, attempts, answers, summaries) and the OAuth rows (clients, tokens, consents) of the user. Also the
 * verification rows for the user's email, and the sessions that the user started by impersonation.
 *
 * It does NOT delete the Better Auth `user`, `session` and `account` rows: Better Auth's removeUser does that, so
 * call this first (the rows are found by user id, not through the user row). Deletes are explicit and child first,
 * because ON DELETE CASCADE is not guaranteed on remote (Turso) connections, and FTS5 tables have no foreign keys.
 * One transaction: either everything is removed or nothing is.
 */
export async function deleteUserData(db: Db, userId: string): Promise<void> {
  await withTx(db, async (t) => {
    const email = await get<{ email: string }>(t, 'SELECT email FROM "user" WHERE id = ?', userId);
    const ownedExams = 'SELECT id FROM exams WHERE user_id = ?';
    const ownedAttempts =
      'SELECT a.id FROM attempts a JOIN exams e ON e.id = a.exam_id WHERE e.user_id = ?';
    const ownedClients = 'SELECT "clientId" FROM "oauthClient" WHERE "userId" = ?';
    const steps: [sql: string, args: string[]][] = [
      [`DELETE FROM materials_fts WHERE exam_id IN (${ownedExams})`, [userId]],
      [`DELETE FROM material_chunks WHERE exam_id IN (${ownedExams})`, [userId]],
      [`DELETE FROM materials WHERE exam_id IN (${ownedExams})`, [userId]],
      [`DELETE FROM attempt_answers WHERE attempt_id IN (${ownedAttempts})`, [userId]],
      [`DELETE FROM attempt_questions WHERE attempt_id IN (${ownedAttempts})`, [userId]],
      [`DELETE FROM attempts WHERE exam_id IN (${ownedExams})`, [userId]],
      [`DELETE FROM questions WHERE exam_id IN (${ownedExams})`, [userId]],
      [`DELETE FROM summaries WHERE exam_id IN (${ownedExams})`, [userId]],
      [`DELETE FROM exams WHERE user_id = ?`, [userId]],
      [`DELETE FROM "oauthAccessToken" WHERE "userId" = ? OR "clientId" IN (${ownedClients})`, [userId, userId]],
      [`DELETE FROM "oauthRefreshToken" WHERE "userId" = ? OR "clientId" IN (${ownedClients})`, [userId, userId]],
      [`DELETE FROM "oauthConsent" WHERE "userId" = ? OR "clientId" IN (${ownedClients})`, [userId, userId]],
      [`DELETE FROM "oauthClientResource" WHERE "clientId" IN (${ownedClients})`, [userId]],
      [`DELETE FROM "oauthClient" WHERE "userId" = ?`, [userId]],
      [`DELETE FROM session WHERE "impersonatedBy" = ?`, [userId]],
    ];
    if (email) steps.push(['DELETE FROM verification WHERE identifier = ?', [email.email]]);
    for (const [sql, args] of steps) await t.execute({ sql, args });
  });
}
