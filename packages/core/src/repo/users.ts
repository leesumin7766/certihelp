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
  loginMethods: LoginMethods;
}

/**
 * How an account signs in, from its Better Auth `account` rows: `email` = email/password (providerId `credential`),
 * `google` = Google (providerId `google`). An account can have both after an explicit link (/settings).
 */
export interface LoginMethods {
  email: boolean;
  google: boolean;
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
    providers: string | null;
  }>(
    db,
    `SELECT u.id, u.email, u.name, u.role, u."createdAt" AS createdAt,
       (SELECT COUNT(*) FROM exams e WHERE e.user_id = u.id) AS examCount,
       (SELECT COUNT(*) FROM questions q JOIN exams e ON e.id = q.exam_id WHERE e.user_id = u.id) AS questionCount,
       (SELECT COUNT(*) FROM attempts a JOIN exams e ON e.id = a.exam_id WHERE e.user_id = u.id) AS attemptCount,
       (SELECT group_concat(a."providerId") FROM account a WHERE a."userId" = u.id) AS providers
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
    loginMethods: loginMethodsFrom(r.providers),
  }));
}

/** Maps Better Auth providerIds (comma-joined, from group_concat) to the login methods shown to the admin. */
export function loginMethodsFrom(providers: string | null | undefined): LoginMethods {
  const ids = (providers ?? '').split(',');
  return { email: ids.includes('credential'), google: ids.includes('google') };
}

/** The login methods of one account (empty when it has no account rows). */
export async function getLoginMethods(db: Db, userId: string): Promise<LoginMethods> {
  const rows = await all<{ providerId: string }>(db, 'SELECT "providerId" FROM account WHERE "userId" = ?', userId);
  return loginMethodsFrom(rows.map((r) => r.providerId).join(','));
}

/** Email comparison rule for ADMIN_EMAILS: case-insensitive, surrounding whitespace ignored. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** True when the email is in the admin list (after normalizing both sides). */
export function isListedAdminEmail(email: string, adminEmails: readonly string[]): boolean {
  const wanted = normalizeEmail(email);
  return wanted.length > 0 && adminEmails.some((listed) => normalizeEmail(listed) === wanted);
}

/**
 * Marks an unverified account as verified when it has a linked Google account. Linking (Better Auth linkSocial) only
 * succeeds when Google reports the same address as verified (email_verified), so the link is proof of the email. This
 * is the case the admin rule needs: an account that was created with a password and later linked to Google. Sign-in
 * with Google already leaves Google's accounts verified, so this only changes password accounts that linked Google.
 * Returns true when the account was changed.
 */
export async function verifyEmailIfGoogleLinked(db: Db, userId: string): Promise<boolean> {
  const res = await db.execute({
    sql: `UPDATE "user" SET "emailVerified" = 1
          WHERE id = ? AND "emailVerified" = 0
            AND EXISTS (SELECT 1 FROM account a WHERE a."userId" = ? AND a."providerId" = 'google')`,
    args: [userId, userId],
  });
  return Number(res.rowsAffected) > 0;
}

export type PromotionResult = 'promoted' | 'already-admin' | 'not-listed' | 'unverified' | 'not-found';

/**
 * Makes the account an admin when its email is in the admin list AND verified (`emailVerified`). Google sign-ins
 * set emailVerified from Google's email_verified claim; email/password sign-ups do not (no verification here), so
 * a listed but unverified address never gets the role. Never demotes: an admin stays admin whatever the list says.
 * Called when a session is created (apps/web/lib/auth.ts), so the owner can sign in with Google after adding the
 * address to ADMIN_EMAILS.
 */
export async function promoteIfListed(db: Db, userId: string, adminEmails: readonly string[]): Promise<PromotionResult> {
  const row = await get<{ email: string; emailVerified: number | boolean; role: string | null }>(
    db,
    'SELECT email, "emailVerified", role FROM "user" WHERE id = ?',
    userId,
  );
  if (!row) return 'not-found';
  if (row.role === 'admin') return 'already-admin';
  if (!isListedAdminEmail(row.email, adminEmails)) return 'not-listed';
  if (!Number(row.emailVerified)) return 'unverified';
  await db.execute({
    sql: `UPDATE "user" SET role = 'admin' WHERE id = ? AND (role IS NULL OR role <> 'admin')`,
    args: [userId],
  });
  return 'promoted';
}

/**
 * Deletes every row of the user's data: exams and everything under them (materials, chunks, FTS index rows,
 * questions, attempts, answers, summaries), the user's question reports (shared questions stay, their reviewer mark is cleared) and the OAuth rows (clients, tokens, consents) of the user. Also the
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
      // Shared bank questions are not the user's to delete: they stay, and only the reviewer mark is cleared.
      [`DELETE FROM question_reports WHERE user_id = ?`, [userId]],
      [`UPDATE question_reports SET resolved_by = NULL WHERE resolved_by = ?`, [userId]],
      [`UPDATE questions SET reviewed_by = NULL WHERE reviewed_by = ?`, [userId]],
      [`DELETE FROM user_goals WHERE user_id = ?`, [userId]],
      [`DELETE FROM user_favorites WHERE user_id = ?`, [userId]],
      [`DELETE FROM user_calendar_tokens WHERE user_id = ?`, [userId]],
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
