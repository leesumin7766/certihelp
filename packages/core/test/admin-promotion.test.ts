import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  promoteIfListed, isListedAdminEmail, getLoginMethods, listUsersWithStats, loginMethodsFrom, verifyEmailIfGoogleLinked,
  type Db,
} from '../src/index';

/** Marks the account's email as verified, as a Google sign-in does (Better Auth sets emailVerified from the IdP). */
async function verify(db: Db, userId: string) {
  await db.execute({ sql: 'UPDATE "user" SET "emailVerified" = 1 WHERE id = ?', args: [userId] });
}

async function roleOf(db: Db, userId: string): Promise<string | null> {
  const r = await db.execute({ sql: 'SELECT role FROM "user" WHERE id = ?', args: [userId] });
  return (r.rows[0]?.role as string | null) ?? null;
}

describe('TC-CORE-13 promoteIfListed (ADMIN_EMAILS + verified email)', () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
  });

  it('verified and listed → admin', async () => {
    const id = await createTestUser(db, 'owner@gmail.com', 'Owner');
    await db.execute({ sql: `UPDATE "user" SET role = 'user' WHERE id = ?`, args: [id] });
    await verify(db, id);
    expect(await promoteIfListed(db, id, ['owner@gmail.com'])).toBe('promoted');
    expect(await roleOf(db, id)).toBe('admin');
  });

  it('unverified and listed → unchanged (email/password sign-ups are never promoted)', async () => {
    const id = await createTestUser(db, 'owner@gmail.com', 'Owner');
    await db.execute({ sql: `UPDATE "user" SET role = 'user' WHERE id = ?`, args: [id] });
    expect(await promoteIfListed(db, id, ['owner@gmail.com'])).toBe('unverified');
    expect(await roleOf(db, id)).toBe('user');
  });

  it('verified but not listed → unchanged', async () => {
    const id = await createTestUser(db, 'someone@gmail.com', 'Someone');
    await db.execute({ sql: `UPDATE "user" SET role = 'user' WHERE id = ?`, args: [id] });
    await verify(db, id);
    expect(await promoteIfListed(db, id, ['owner@gmail.com'])).toBe('not-listed');
    expect(await roleOf(db, id)).toBe('user');
  });

  it('already admin → unchanged, and never demoted even when not listed', async () => {
    const id = await createTestUser(db, 'former@gmail.com', 'Former');
    await db.execute({ sql: `UPDATE "user" SET role = 'admin' WHERE id = ?`, args: [id] });
    await verify(db, id);
    expect(await promoteIfListed(db, id, ['owner@gmail.com'])).toBe('already-admin');
    expect(await roleOf(db, id)).toBe('admin');
    expect(await promoteIfListed(db, id, ['former@gmail.com'])).toBe('already-admin');
    expect(await roleOf(db, id)).toBe('admin');
  });

  it('matches the email case-insensitively and ignores surrounding whitespace on both sides', async () => {
    const mixedCase = await createTestUser(db, 'Owner@Gmail.COM', 'Mixed');
    await verify(db, mixedCase);
    expect(await promoteIfListed(db, mixedCase, ['  owner@gmail.com ', 'other@x.dev'])).toBe('promoted');

    const lower = await createTestUser(db, 'boss@gmail.com', 'Boss');
    await verify(db, lower);
    expect(await promoteIfListed(db, lower, ['\tBOSS@GMAIL.COM'])).toBe('promoted');
    expect(await roleOf(db, lower)).toBe('admin');
  });

  it('an empty list, a blank entry, or a missing user never promotes', async () => {
    const id = await createTestUser(db, 'owner@gmail.com', 'Owner');
    await verify(db, id);
    expect(await promoteIfListed(db, id, [])).toBe('not-listed');
    expect(await promoteIfListed(db, id, [''])).toBe('not-listed');
    expect(await promoteIfListed(db, 'no-such-user', ['owner@gmail.com'])).toBe('not-found');
  });

  it('isListedAdminEmail normalizes both sides', () => {
    expect(isListedAdminEmail(' A@B.com ', ['a@b.COM'])).toBe(true);
    expect(isListedAdminEmail('a@b.com', ['a@c.com'])).toBe(false);
    expect(isListedAdminEmail('   ', ['   '])).toBe(false);
  });
});

describe('TC-CORE-15 a linked Google account verifies a password account', () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
  });

  async function addAccount(userId: string, providerId: string) {
    const now = '2026-01-01T00:00:00.000Z';
    await db.execute({
      sql: `INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)`,
      args: [`acc-${providerId}-${userId}`, `${providerId}-${userId}`, providerId, userId, now, now],
    });
  }

  it('unverified + google account → verified (true); the admin rule then applies', async () => {
    const id = await createTestUser(db, 'owner@gmail.com', 'Owner');
    await addAccount(id, 'credential');
    await addAccount(id, 'google');
    expect(await verifyEmailIfGoogleLinked(db, id)).toBe(true);
    expect(await promoteIfListed(db, id, ['owner@gmail.com'])).toBe('promoted');
  });

  it('unverified with only a password account → unchanged', async () => {
    const id = await createTestUser(db, 'plain@gmail.com', 'Plain');
    await addAccount(id, 'credential');
    expect(await verifyEmailIfGoogleLinked(db, id)).toBe(false);
    expect(await promoteIfListed(db, id, ['plain@gmail.com'])).toBe('unverified');
  });

  it('already verified, or unknown user → unchanged', async () => {
    const id = await createTestUser(db, 'done@gmail.com', 'Done');
    await addAccount(id, 'google');
    await verify(db, id);
    expect(await verifyEmailIfGoogleLinked(db, id)).toBe(false);
    expect(await verifyEmailIfGoogleLinked(db, 'no-such-user')).toBe(false);
  });
});

describe('TC-CORE-14 login methods of an account (/admin 로그인 방식 column)', () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
  });

  async function addAccount(userId: string, providerId: string) {
    const now = '2026-01-01T00:00:00.000Z';
    await db.execute({
      sql: `INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)`,
      args: [`acc-${providerId}-${userId}`, `${providerId}-${userId}`, providerId, userId, now, now],
    });
  }

  it('maps providerIds: credential → email, google → Google, both → both, none → neither', () => {
    expect(loginMethodsFrom('credential')).toEqual({ email: true, google: false });
    expect(loginMethodsFrom('google')).toEqual({ email: false, google: true });
    expect(loginMethodsFrom('credential,google')).toEqual({ email: true, google: true });
    expect(loginMethodsFrom(null)).toEqual({ email: false, google: false });
  });

  it('reads the methods from the account table, per user, in the admin list', async () => {
    const emailOnly = await createTestUser(db, 'email@x.dev', 'Email');
    await addAccount(emailOnly, 'credential');
    const googleOnly = await createTestUser(db, 'google@x.dev', 'Google');
    await addAccount(googleOnly, 'google');
    const both = await createTestUser(db, 'both@x.dev', 'Both');
    await addAccount(both, 'credential');
    await addAccount(both, 'google');

    expect(await getLoginMethods(db, emailOnly)).toEqual({ email: true, google: false });
    expect(await getLoginMethods(db, googleOnly)).toEqual({ email: false, google: true });
    expect(await getLoginMethods(db, both)).toEqual({ email: true, google: true });

    const rows = await listUsersWithStats(db);
    expect(rows.find((r) => r.id === googleOnly)!.loginMethods).toEqual({ email: false, google: true });
    expect(rows.find((r) => r.id === both)!.loginMethods).toEqual({ email: true, google: true });
  });
});
