import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@libsql/client';
import { openDb, migrate, createExam, listAttempts, startAttempt, saveQuestions, resolveDbUrl, getUserRole } from '../src/index';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';

const TABLES = [
  'exams', 'materials', 'material_chunks', 'materials_fts', 'questions',
  'attempts', 'attempt_questions', 'attempt_answers', 'summaries',
  'user', 'session', 'account', 'verification',
  // v5: remote MCP OAuth (Better Auth jwt + oauth-provider)
  'jwks', 'oauthClient', 'oauthResource', 'oauthClientResource', 'oauthAccessToken', 'oauthRefreshToken', 'oauthConsent',
];

async function appliedVersions(db: { execute: (sql: string) => Promise<{ rows: Record<string, unknown>[] }> }) {
  return (await db.execute('SELECT version FROM _migrations ORDER BY version')).rows.map((r) => Number(r.version));
}

describe('db', () => {
  it('TC-CORE-01 creates all tables on a new DB and migrations are idempotent', async () => {
    const db = await createTestDb();
    const names = (await db.execute("SELECT name FROM sqlite_master WHERE type IN ('table')")).rows.map((r) =>
      String(r.name),
    );
    for (const t of TABLES) expect(names).toContain(t);
    expect(await appliedVersions(db)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);

    await migrate(db);
    await migrate(db);
    expect(await appliedVersions(db)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    db.close();
  });

  it('TC-CORE-01 migration v6 adds the role columns, gives users a role, and seeds the admin only once', async () => {
    const db = await createTestDb();
    // Rewind a new database to v5: drop the v6 columns and its record (SQLite supports DROP COLUMN for plain columns).
    await db.execute('ALTER TABLE "user" DROP COLUMN "role"');
    await db.execute('ALTER TABLE "user" DROP COLUMN "banned"');
    await db.execute('ALTER TABLE "user" DROP COLUMN "banReason"');
    await db.execute('ALTER TABLE "user" DROP COLUMN "banExpires"');
    await db.execute('ALTER TABLE session DROP COLUMN "impersonatedBy"');
    await db.execute('DELETE FROM _migrations WHERE version = 6');
    const seeded = await createTestUser(db, 'admin@certihelp.test', 'Seed Admin');
    const other = await createTestUser(db, 'other@test.dev', 'Other');
    expect(await appliedVersions(db)).toEqual([1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13]);

    await migrate(db);
    expect(await appliedVersions(db)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(await getUserRole(db, seeded)).toBe('admin');
    expect(await getUserRole(db, other)).toBe('user');

    // Recorded, so it never runs again: a later demotion of the seeded account sticks.
    await db.execute({ sql: `UPDATE "user" SET role = 'user' WHERE id = ?`, args: [seeded] });
    await migrate(db);
    expect(await getUserRole(db, seeded)).toBe('user');

    // Running the step again by hand (columns already exist) is a no-op for the ALTER statements.
    await db.execute('DELETE FROM _migrations WHERE version = 6');
    await expect(migrate(db)).resolves.toBeUndefined();
    expect(await appliedVersions(db)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    db.close();
  });

  it('TC-CORE-01 enables foreign keys and enforces them', async () => {
    const db = await openDb({ url: ':memory:' });
    expect(Number((await db.execute('PRAGMA foreign_keys')).rows[0].foreign_keys)).toBe(1);
    await expect(
      db.execute("INSERT INTO materials (exam_id, title, content, created_at) VALUES (999, 't', 'c', 'x')"),
    ).rejects.toThrow(/FOREIGN KEY/);
    db.close();
  });

  it('resolves the connection URL: argument, CERTIHELP_DB_URL, TURSO_DATABASE_URL, CERTIHELP_DB, default', () => {
    const keys = ['CERTIHELP_DB_URL', 'TURSO_DATABASE_URL', 'CERTIHELP_DB'] as const;
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    try {
      for (const k of keys) delete process.env[k];
      expect(resolveDbUrl({ url: ':memory:' })).toBe(':memory:');
      expect(resolveDbUrl({ defaultFile: '/srv/x/certihelp.db' })).toBe('file:/srv/x/certihelp.db');
      expect(resolveDbUrl()).toMatch(/^file:.*certihelp\.db$/);

      process.env.CERTIHELP_DB = '/legacy/path.db';
      expect(resolveDbUrl()).toBe('file:/legacy/path.db');
      process.env.TURSO_DATABASE_URL = 'libsql://demo.turso.io';
      expect(resolveDbUrl()).toBe('libsql://demo.turso.io');
      process.env.CERTIHELP_DB_URL = 'file:/new/path.db';
      expect(resolveDbUrl()).toBe('file:/new/path.db');
      expect(resolveDbUrl({ url: 'file:/arg.db' })).toBe('file:/arg.db');
    } finally {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  describe('legacy databases (pre-libSQL: PRAGMA user_version, no _migrations)', () => {
    let dir: string | undefined;
    afterEach(() => {
      if (dir) rmSync(dir, { recursive: true, force: true });
      dir = undefined;
    });

    /** Builds a file in the shape the previous code left behind, with user_version = `version`. */
    async function makeLegacyFile(
      version: 1 | 2,
    ): Promise<{ file: string; url: string; examId: number; attemptId: number; uid: string }> {
      dir = mkdtempSync(join(tmpdir(), 'certihelp-mig-'));
      const file = join(dir, 'old.db');
      const url = `file:${file.replace(/\\/g, '/')}`;
      const fresh = await openDb({ url });
      const uid = await createTestUser(fresh, 'legacy@test.dev');
      const examId = (await createExam(fresh, uid, { name: '이전 시험' })).id;
      const qid = (await saveQuestions(
        fresh,
        uid,
        examId,
        [{ subject: 'A', type: 'multiple_choice', question: 'q', choices: ['a', 'b'], answer: 1 }],
        'mcp',
      )).saved[0].id;
      const attemptId = (await startAttempt(fresh, uid, examId, 'practice', [qid])).id;
      // Shape of a pre-accounts database: no Better Auth tables and no _migrations. Foreign keys are off
      // so the user table can go while exams.user_id still points at it.
      await fresh.execute('PRAGMA foreign_keys = OFF');
      await fresh.execute('DROP TABLE _migrations');
      for (const t of ['session', 'account', 'verification', '"user"']) await fresh.execute(`DROP TABLE ${t}`);
      if (version === 1) await fresh.execute('ALTER TABLE attempts DROP COLUMN abandoned');
      await fresh.execute(`PRAGMA user_version = ${version}`);
      fresh.close();
      return { file, url, examId, attemptId, uid };
    }

    it('TC-CORE-01 upgrades a v1 database file (no abandoned column) and keeps its data', async () => {
      const { url, examId, attemptId, uid } = await makeLegacyFile(1);
      const raw = createClient({ url });
      expect((await raw.execute('PRAGMA table_info(attempts)')).rows.map((c) => c.name)).not.toContain('abandoned');
      expect((await raw.execute("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = '_migrations'")).rows[0].n).toBe(0);
      raw.close();

      const db = await openDb({ url });
      const col = (await db.execute('PRAGMA table_info(attempts)')).rows.find((c) => c.name === 'abandoned');
      expect(col).toBeDefined();
      expect(String(col!.dflt_value)).toBe('0');
      expect(await appliedVersions(db)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
      const listed = await listAttempts(db, uid, examId);
      expect(listed.map((a) => a.id)).toEqual([attemptId]);
      expect(listed[0].abandoned).toBe(false);
      await migrate(db); // re-running on the upgraded file is a no-op
      expect(await appliedVersions(db)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
      db.close();
    });

    it('TC-CORE-01 bootstraps _migrations from user_version 2 without re-running v2', async () => {
      // v2 is not safe to re-run blindly (ALTER TABLE ADD COLUMN would fail), so the bootstrap must skip it.
      const { url, examId, attemptId, uid } = await makeLegacyFile(2);
      const db = await openDb({ url });
      expect(await appliedVersions(db)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
      expect((await listAttempts(db, uid, examId)).map((a) => a.id)).toEqual([attemptId]);
      db.close();
    });
  });
});
