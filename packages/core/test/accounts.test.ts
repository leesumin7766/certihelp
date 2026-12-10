import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  createExam, getExam, listExams, saveQuestions, startAttempt, recordAnswer, getAttempt, getAttemptQuestions,
  listAttempts, getSubjectStats, getWrongAnswers, getQuestion, saveSummary, getSummary, listSummaries,
  addMaterial, searchMaterials, claimOrphanExams, findUserByEmail, listUsers, type Db,
} from '../src/index';

const mc = (subject: string, answer: number) => ({
  subject, type: 'multiple_choice', question: `${subject}-${answer}`, choices: ['a', 'b', 'c', 'd'], answer,
});

describe('TC-CORE-11 per-user ownership', () => {
  let db: Db;
  let alice: string;
  let bob: string;
  let examId: number;
  let qIds: number[];
  let attemptId: number;

  beforeEach(async () => {
    db = await createTestDb();
    alice = await createTestUser(db, 'alice@test.dev', 'Alice');
    bob = await createTestUser(db, 'bob@test.dev', 'Bob');
    examId = (await createExam(db, alice, { name: '앨리스 시험' })).id;
    qIds = (await saveQuestions(db, alice, examId, [mc('A', 0), mc('A', 1)], 'mcp')).saved.map((q) => q.id);
    attemptId = (await startAttempt(db, alice, examId, 'mock', qIds)).id;
    await recordAnswer(db, alice, attemptId, qIds[0], 0);
  });

  it('lists and fetches only the owner exam', async () => {
    expect((await listExams(db, bob)).map((e) => e.id)).toEqual([]);
    expect((await listExams(db, alice)).map((e) => e.id)).toEqual([examId]);
    expect(await getExam(db, bob, examId)).toBeNull();
    expect(await getExam(db, alice, examId)).not.toBeNull();
  });

  it('rejects writes and reads scoped to another user exam as not found', async () => {
    await expect(saveQuestions(db, bob, examId, [mc('X', 0)], 'mcp')).rejects.toThrow(/exam not found/);
    await expect(addMaterial(db, bob, examId, 't', 'c')).rejects.toThrow(/exam not found/);
    await expect(searchMaterials(db, bob, examId, '정규')).rejects.toThrow(/exam not found/);
    await expect(saveSummary(db, bob, examId, { title: 't', markdown: 'm' })).rejects.toThrow(/exam not found/);
    await expect(startAttempt(db, bob, examId, 'practice', qIds)).rejects.toThrow(/exam not found/);
    await expect(getSubjectStats(db, bob, examId)).rejects.toThrow(/exam not found/);
    await expect(getWrongAnswers(db, bob, examId)).rejects.toThrow(/exam not found/);
  });

  it('treats another user attempt, question and summary ids as missing', async () => {
    expect(await getAttempt(db, bob, attemptId)).toBeNull();
    expect(await getQuestion(db, bob, qIds[0])).toBeNull();
    await expect(getAttemptQuestions(db, bob, attemptId)).rejects.toThrow(/attempt not found/);
    await expect(recordAnswer(db, bob, attemptId, qIds[1], 1)).rejects.toThrow(/attempt not found/);
    await expect(recordAnswer(db, bob, 0, qIds[1], 1)).rejects.toThrow(/attempt not found/);
    expect(await listAttempts(db, alice, examId)).toHaveLength(1);

    const s = await saveSummary(db, alice, examId, { title: '요약', markdown: '# 요약' });
    expect(await getSummary(db, bob, s.id)).toBeNull();
    expect(await getSummary(db, alice, s.id)).toEqual(s);
  });

  it('keeps each user data separate when both own exams', async () => {
    const bobExam = (await createExam(db, bob, { name: '밥 시험' })).id;
    await saveQuestions(db, bob, bobExam, [mc('B', 0)], 'mcp');
    expect((await listExams(db, alice)).map((e) => e.name)).toEqual(['앨리스 시험']);
    expect((await listExams(db, bob)).map((e) => e.name)).toEqual(['밥 시험']);
    expect((await getAttempt(db, alice, attemptId))!.answers).toHaveLength(1);
  });
});

describe('accounts: orphan claim and lookups', () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
  });

  it('claimOrphanExams gives exams with no owner to the user and leaves owned exams alone', async () => {
    const first = await createTestUser(db, 'first@test.dev');
    const other = await createTestUser(db, 'other@test.dev');
    const owned = (await createExam(db, other, { name: '소유됨' })).id;
    // Pre-accounts rows: no owner.
    await db.execute({ sql: "INSERT INTO exams (name, subjects, time_limit_min, pass_score, created_at) VALUES ('옛 시험 1', '[]', 60, 60, 'x')", args: [] });
    await db.execute({ sql: "INSERT INTO exams (name, subjects, time_limit_min, pass_score, created_at) VALUES ('옛 시험 2', '[]', 60, 60, 'x')", args: [] });

    expect(await claimOrphanExams(db, first)).toBe(2);
    expect((await listExams(db, first)).map((e) => e.name)).toEqual(['옛 시험 1', '옛 시험 2']);
    expect((await getExam(db, other, owned))!.name).toBe('소유됨');
    expect(await claimOrphanExams(db, first)).toBe(0);
  });

  it('finds users by email case-insensitively and lists them', async () => {
    const id = await createTestUser(db, 'Mixed@Test.dev', '혼합');
    expect(await findUserByEmail(db, 'mixed@test.dev')).toEqual({ id, email: 'Mixed@Test.dev', name: '혼합' });
    expect(await findUserByEmail(db, 'nobody@test.dev')).toBeNull();
    expect((await listUsers(db)).map((u) => u.id)).toEqual([id]);
  });
});
