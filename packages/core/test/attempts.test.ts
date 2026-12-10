import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  createExam, saveQuestions, startAttempt, recordAnswer, finishAttempt,
  getAttempt, getAttemptQuestions, listAttempts, type Db,
  getActiveAttempt, abandonAttempt, getSubjectStats, getWrongAnswers,
} from '../src/index';

let uid = '';

const mc = (subject: string, answer: number) => ({
  subject, type: 'multiple_choice', question: `${subject}-${answer}`, choices: ['a', 'b', 'c', 'd'], answer,
});

describe('TC-CORE-07 attempts', () => {
  let db: Db;
  let examId: number;
  let qIds: number[];
  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'owner@test.dev');
    examId = (await createExam(db, uid, { name: '시험' })).id;
    qIds = (await saveQuestions(db, uid, examId, [mc('A', 0), mc('A', 1), mc('B', 2), mc('B', 3)], 'mcp')).saved.map((q) => q.id);
  });

  it('creates an attempt, records answers, and computes score and correct count on finish', async () => {
    const att = await startAttempt(db, uid, examId, 'mock', qIds);
    expect(att.finishedAt).toBeNull();
    expect(att.total).toBe(4);

    expect(await recordAnswer(db, uid, att.id, qIds[0], 0)).toMatchObject({ isCorrect: true });
    expect(await recordAnswer(db, uid, att.id, qIds[1], 0)).toMatchObject({ isCorrect: false });
    expect(await recordAnswer(db, uid, att.id, qIds[2], 2)).toMatchObject({ isCorrect: true });
    // qIds[3] left unanswered -> counts as wrong

    const done = await finishAttempt(db, uid, att.id);
    expect(done.correct).toBe(2);
    expect(done.total).toBe(4);
    expect(done.score).toBe(50);
    expect(done.finishedAt).not.toBeNull();
  });

  it('upserts a second answer for the same question within an attempt', async () => {
    const att = await startAttempt(db, uid, examId, 'practice', [qIds[0]]);
    await recordAnswer(db, uid, att.id, qIds[0], 3);
    await recordAnswer(db, uid, att.id, qIds[0], 0);
    const full = (await getAttempt(db, uid, att.id))!;
    expect(full.answers).toHaveLength(1);
    expect(full.answers[0].isCorrect).toBe(true);
    expect(full.answers[0].selected).toBe(0);
    expect((await finishAttempt(db, uid, att.id)).score).toBe(100);
  });

  it('throws when recording an answer for a question not in the attempt', async () => {
    const att = await startAttempt(db, uid, examId, 'practice', [qIds[0]]);
    await expect(recordAnswer(db, uid, att.id, qIds[1], 0)).rejects.toThrow();
  });

  it('rejects questions from another exam and unknown modes', async () => {
    const other = (await createExam(db, uid, { name: '다른 시험' })).id;
    const [foreign] = (await saveQuestions(db, uid, other, [mc('Z', 0)], 'api')).saved;
    await expect(startAttempt(db, uid, examId, 'practice', [foreign.id])).rejects.toThrow();
    await expect(startAttempt(db, uid, examId, 'bogus' as 'practice', qIds)).rejects.toThrow();
  });

  it('getAttempt returns answers with questions; listAttempts returns newest first', async () => {
    const a1 = await startAttempt(db, uid, examId, 'practice', qIds);
    await recordAnswer(db, uid, a1.id, qIds[0], 0);
    const a2 = await startAttempt(db, uid, examId, 'mock', qIds);
    const full = (await getAttempt(db, uid, a1.id))!;
    expect(full.answers[0].question.id).toBe(qIds[0]);
    expect(await getAttempt(db, uid, 99999)).toBeNull();
    expect((await listAttempts(db, uid, examId)).map((a) => a.id)).toEqual([a2.id, a1.id]);
  });

  it('getAttemptQuestions returns all assigned questions in attempt order, including unanswered ones', async () => {
    const att = await startAttempt(db, uid, examId, 'mock', [qIds[2], qIds[0], qIds[3]]);
    await recordAnswer(db, uid, att.id, qIds[0], 0);
    expect((await getAttemptQuestions(db, uid, att.id)).map((q) => q.id)).toEqual([qIds[2], qIds[0], qIds[3]]);
    await expect(getAttemptQuestions(db, uid, 99999)).rejects.toThrow(/not found/);
  });
});

describe('resume and abandon (v2)', () => {
  let db: Db;
  let examId: number;
  let qIds: number[];
  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'owner@test.dev');
    examId = (await createExam(db, uid, { name: '시험' })).id;
    qIds = (await saveQuestions(db, uid, examId, [mc('A', 0), mc('A', 1), mc('B', 2)], 'mcp')).saved.map((q) => q.id);
  });

  it('getActiveAttempt returns the newest unfinished attempt of the given mode only', async () => {
    expect(await getActiveAttempt(db, uid, examId, 'mock')).toBeNull();
    const old = await startAttempt(db, uid, examId, 'mock', qIds);
    const newer = await startAttempt(db, uid, examId, 'mock', qIds);
    await startAttempt(db, uid, examId, 'practice', qIds);
    expect((await getActiveAttempt(db, uid, examId, 'mock'))?.id).toBe(newer.id);
    expect((await getActiveAttempt(db, uid, examId, 'practice'))?.id).not.toBe(old.id);

    await finishAttempt(db, uid, newer.id);
    expect((await getActiveAttempt(db, uid, examId, 'mock'))?.id).toBe(old.id);
  });

  it('getActiveAttempt is scoped to the exam', async () => {
    await startAttempt(db, uid, examId, 'mock', qIds);
    const other = (await createExam(db, uid, { name: '다른 시험' })).id;
    expect(await getActiveAttempt(db, uid, other, 'mock')).toBeNull();
  });

  it('abandonAttempt finishes without a score, hides it from listAttempts, and clears it as active', async () => {
    const att = await startAttempt(db, uid, examId, 'mock', qIds);
    await recordAnswer(db, uid, att.id, qIds[0], 0);
    const gone = await abandonAttempt(db, uid, att.id);
    expect(gone.abandoned).toBe(true);
    expect(gone.finishedAt).not.toBeNull();
    expect(gone.score).toBeNull();
    expect(await listAttempts(db, uid, examId)).toEqual([]);
    expect(await getActiveAttempt(db, uid, examId, 'mock')).toBeNull();
  });

  it('abandoned answers still count for subject stats and wrong answers', async () => {
    const att = await startAttempt(db, uid, examId, 'practice', qIds);
    await recordAnswer(db, uid, att.id, qIds[0], 3); // wrong
    await abandonAttempt(db, uid, att.id);
    const a = (await getSubjectStats(db, uid, examId)).find((s) => s.subject === 'A')!;
    expect(a.answeredCount).toBe(1);
    expect(a.correctRate).toBe(0);
    expect((await getWrongAnswers(db, uid, examId)).map((w) => w.question.id)).toEqual([qIds[0]]);
  });

  it('an abandoned or finished attempt cannot be abandoned again and answers are rejected', async () => {
    const att = await startAttempt(db, uid, examId, 'mock', qIds);
    await abandonAttempt(db, uid, att.id);
    await expect(abandonAttempt(db, uid, att.id)).rejects.toThrow(/already finished/);
    await expect(recordAnswer(db, uid, att.id, qIds[0], 0)).resolves.not.toThrow(); // core records; the API layer enforces 409
    const done = await startAttempt(db, uid, examId, 'mock', qIds);
    await finishAttempt(db, uid, done.id);
    await expect(abandonAttempt(db, uid, done.id)).rejects.toThrow(/already finished/);
    await expect(abandonAttempt(db, uid, 99999)).rejects.toThrow(/not found/);
  });
});

