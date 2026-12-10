import { describe, it, expect } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  createExam, saveQuestions, startAttempt, recordAnswer, addMaterial, saveSummary,
  getUserRole, countAdmins, listUsersWithStats, deleteUserData, type Db,
} from '../src/index';

const mc = (subject: string, answer: number) => ({
  subject, type: 'multiple_choice', question: `${subject}-${answer}`, choices: ['a', 'b', 'c', 'd'], answer,
});

const now = '2026-01-01T00:00:00.000Z';

/** Gives a user every kind of row the app and Better Auth keep for it. Returns the ids for the assertions. */
async function fillUserData(db: Db, userId: string, email: string) {
  const exam = await createExam(db, userId, { name: `${email} 시험` });
  const qs = await saveQuestions(db, userId, exam.id, [mc('A', 0), mc('A', 1)], 'mcp');
  const qIds = qs.saved.map((q) => q.id);
  await addMaterial(db, userId, exam.id, '자료', '정규화는 이행 함수 종속을 제거하는 과정이다. 제3정규형 설명.');
  const attempt = await startAttempt(db, userId, exam.id, 'mock', qIds);
  await recordAnswer(db, userId, attempt.id, qIds[0], 0);
  await saveSummary(db, userId, exam.id, { title: '요약', markdown: '# 요약' });

  // Better Auth rows of the user: session, account, verification (the user row itself is created by createTestUser).
  await db.execute({
    sql: 'INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "userId") VALUES (?, ?, ?, ?, ?, ?)',
    args: [`s-${userId}`, now, `tok-${userId}`, now, now, userId],
  });
  await db.execute({
    sql: 'INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)',
    args: [`a-${userId}`, userId, 'credential', userId, now, now],
  });
  await db.execute({
    sql: 'INSERT INTO verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)',
    args: [`v-${userId}`, email, 'code', now, now, now],
  });
  // OAuth rows (remote MCP): client, resource, token pair, consent and a client-resource link.
  const clientId = `client-${userId}`;
  await db.execute({
    sql: 'INSERT INTO "oauthClient" (id, "clientId", "redirectUris", "userId", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)',
    args: [`oc-${userId}`, clientId, '["http://localhost/cb"]', userId, now, now],
  });
  await db.execute({
    sql: 'INSERT OR IGNORE INTO "oauthResource" (id, identifier, name) VALUES (?, ?, ?)',
    args: ['res-1', 'https://certihelp.test/api/mcp', 'MCP'],
  });
  await db.execute({
    sql: 'INSERT INTO "oauthClientResource" (id, "clientId", "resourceId") VALUES (?, ?, ?)',
    args: [`ocr-${userId}`, clientId, 'https://certihelp.test/api/mcp'],
  });
  await db.execute({
    sql: 'INSERT INTO "oauthAccessToken" (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes) VALUES (?, ?, ?, ?, ?, ?, ?)',
    args: [`at-${userId}`, `at-tok-${userId}`, clientId, userId, now, now, 'openid'],
  });
  await db.execute({
    sql: 'INSERT INTO "oauthRefreshToken" (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes) VALUES (?, ?, ?, ?, ?, ?, ?)',
    args: [`rt-${userId}`, `rt-tok-${userId}`, clientId, userId, now, now, 'openid'],
  });
  await db.execute({
    sql: 'INSERT INTO "oauthConsent" (id, "clientId", "userId", scopes, "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)',
    args: [`oco-${userId}`, clientId, userId, 'openid', now, now],
  });
  return { examId: exam.id, qIds, attemptId: attempt.id };
}

/** Removes the Better Auth user row with its sessions and accounts, as Better Auth's removeUser does. */
async function removeAuthUser(db: Db, userId: string) {
  await db.execute({ sql: 'DELETE FROM session WHERE "userId" = ?', args: [userId] });
  await db.execute({ sql: 'DELETE FROM account WHERE "userId" = ?', args: [userId] });
  await db.execute({ sql: 'DELETE FROM "user" WHERE id = ?', args: [userId] });
}

async function tableNames(db: Db): Promise<string[]> {
  return (
    await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '_migrations'",
    )
  ).rows.map((r) => String(r.name));
}

describe('TC-CORE-12 roles and removal of a user', () => {
  it('reads roles: new accounts are users, unknown ids have no role, admins are counted', async () => {
    const db = await createTestDb();
    const alice = await createTestUser(db, 'alice@test.dev', 'Alice');
    expect(await getUserRole(db, alice)).toBe('user');
    expect(await getUserRole(db, 'missing-user')).toBeNull();
    expect(await countAdmins(db)).toBe(0);

    await db.execute({ sql: `UPDATE "user" SET role = 'admin' WHERE id = ?`, args: [alice] });
    expect(await getUserRole(db, alice)).toBe('admin');
    expect(await countAdmins(db)).toBe(1);
    db.close();
  });

  it('lists every user with counts of their own exams, questions and attempts only', async () => {
    const db = await createTestDb();
    const alice = await createTestUser(db, 'alice@test.dev', 'Alice');
    const bob = await createTestUser(db, 'bob@test.dev', 'Bob');
    await fillUserData(db, alice, 'alice@test.dev');
    await createExam(db, bob, { name: 'Bob 시험' });

    const rows = await listUsersWithStats(db);
    expect(rows.map((r) => r.email).sort()).toEqual(['alice@test.dev', 'bob@test.dev']);
    const a = rows.find((r) => r.id === alice)!;
    expect(a).toMatchObject({ name: 'Alice', role: 'user', examCount: 1, questionCount: 2, attemptCount: 1 });
    const b = rows.find((r) => r.id === bob)!;
    expect(b).toMatchObject({ examCount: 1, questionCount: 0, attemptCount: 0 });
    db.close();
  });

  it('deleting a user removes every row of the user in every table and leaves other users alone', async () => {
    const db = await createTestDb();
    const alice = await createTestUser(db, 'alice@test.dev', 'Alice');
    const bob = await createTestUser(db, 'bob@test.dev', 'Bob');
    const aliceData = await fillUserData(db, alice, 'alice@test.dev');
    const bobData = await fillUserData(db, bob, 'bob@test.dev');

    // Rows that point at alice from another user's session: an impersonation session that alice started.
    await db.execute({
      sql: 'INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "userId", "impersonatedBy") VALUES (?, ?, ?, ?, ?, ?, ?)',
      args: ['imp-1', now, 'imp-tok', now, now, bob, alice],
    });

    const count = async (sql: string, ...args: (string | number)[]) =>
      Number((await db.execute({ sql, args })).rows[0].n);
    const bobBefore = {
      exams: await count('SELECT COUNT(*) AS n FROM exams WHERE user_id = ?', bob),
      questions: await count('SELECT COUNT(*) AS n FROM questions WHERE exam_id = ?', bobData.examId),
      fts: await count('SELECT COUNT(*) AS n FROM materials_fts WHERE exam_id = ?', bobData.examId),
      attempts: await count('SELECT COUNT(*) AS n FROM attempts WHERE id = ?', bobData.attemptId),
    };
    expect(await count('SELECT COUNT(*) AS n FROM materials_fts WHERE exam_id = ?', aliceData.examId)).toBe(1);

    // What the admin route does: app data first, then the Better Auth rows.
    await deleteUserData(db, alice);
    await removeAuthUser(db, alice);

    expect(await getUserRole(db, alice)).toBeNull();
    expect(await count('SELECT COUNT(*) AS n FROM materials_fts WHERE exam_id = ?', aliceData.examId)).toBe(0);

    // No table keeps any value that names alice (user id or email), in any column.
    for (const table of await tableNames(db)) {
      const rows = (await db.execute(`SELECT * FROM "${table}"`)).rows;
      const leftovers = rows.filter((r) =>
        Object.values(r).some((v) => typeof v === 'string' && (v === alice || v === 'alice@test.dev' || v.includes(alice))),
      );
      expect(leftovers, `table ${table}`).toEqual([]);
    }

    // Bob's data is intact.
    expect(bobBefore.exams).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM exams WHERE user_id = ?', bob)).toBe(bobBefore.exams);
    expect(await count('SELECT COUNT(*) AS n FROM questions WHERE exam_id = ?', bobData.examId)).toBe(bobBefore.questions);
    expect(await count('SELECT COUNT(*) AS n FROM materials_fts WHERE exam_id = ?', bobData.examId)).toBe(bobBefore.fts);
    expect(await count('SELECT COUNT(*) AS n FROM attempts WHERE id = ?', bobData.attemptId)).toBe(bobBefore.attempts);
    db.close();
  });

  it('deleting a user with no data is a no-op for the data step and is safe to repeat', async () => {
    const db = await createTestDb();
    const carol = await createTestUser(db, 'carol@test.dev', 'Carol');
    await deleteUserData(db, carol);
    await deleteUserData(db, carol);
    await removeAuthUser(db, carol);
    expect(await getUserRole(db, carol)).toBeNull();
    db.close();
  });
});
