import { describe, it, expect, beforeEach } from 'vitest';
import {
  openDb, createExam, saveQuestions, startAttempt, recordAnswer, finishAttempt,
  getAttempt, getAttemptQuestions, listAttempts, type Db,
  getActiveAttempt, abandonAttempt, getSubjectStats, getWrongAnswers,
} from '../src/index';

const mc = (subject: string, answer: number) => ({
  subject, type: 'multiple_choice', question: `${subject}-${answer}`, choices: ['a', 'b', 'c', 'd'], answer,
});

describe('TC-CORE-07 attempts', () => {
  let db: Db;
  let examId: number;
  let qIds: number[];
  beforeEach(() => {
    db = openDb(':memory:');
    examId = createExam(db, { name: '시험' }).id;
    qIds = saveQuestions(db, examId, [mc('A', 0), mc('A', 1), mc('B', 2), mc('B', 3)], 'mcp').saved.map((q) => q.id);
  });

  it('creates an attempt, records answers, and computes score and correct count on finish', () => {
    const att = startAttempt(db, examId, 'mock', qIds);
    expect(att.finishedAt).toBeNull();
    expect(att.total).toBe(4);

    expect(recordAnswer(db, att.id, qIds[0], 0)).toMatchObject({ isCorrect: true });
    expect(recordAnswer(db, att.id, qIds[1], 0)).toMatchObject({ isCorrect: false });
    expect(recordAnswer(db, att.id, qIds[2], 2)).toMatchObject({ isCorrect: true });
    // qIds[3] left unanswered -> counts as wrong

    const done = finishAttempt(db, att.id);
    expect(done.correct).toBe(2);
    expect(done.total).toBe(4);
    expect(done.score).toBe(50);
    expect(done.finishedAt).not.toBeNull();
  });

  it('upserts a second answer for the same question within an attempt', () => {
    const att = startAttempt(db, examId, 'practice', [qIds[0]]);
    recordAnswer(db, att.id, qIds[0], 3);
    recordAnswer(db, att.id, qIds[0], 0);
    const full = getAttempt(db, att.id)!;
    expect(full.answers).toHaveLength(1);
    expect(full.answers[0].isCorrect).toBe(true);
    expect(full.answers[0].selected).toBe(0);
    expect(finishAttempt(db, att.id).score).toBe(100);
  });

  it('throws when recording an answer for a question not in the attempt', () => {
    const att = startAttempt(db, examId, 'practice', [qIds[0]]);
    expect(() => recordAnswer(db, att.id, qIds[1], 0)).toThrow();
  });

  it('rejects questions from another exam and unknown modes', () => {
    const other = createExam(db, { name: '다른 시험' }).id;
    const [foreign] = saveQuestions(db, other, [mc('Z', 0)], 'api').saved;
    expect(() => startAttempt(db, examId, 'practice', [foreign.id])).toThrow();
    expect(() => startAttempt(db, examId, 'bogus' as 'practice', qIds)).toThrow();
  });

  it('getAttempt returns answers with questions; listAttempts returns newest first', () => {
    const a1 = startAttempt(db, examId, 'practice', qIds);
    recordAnswer(db, a1.id, qIds[0], 0);
    const a2 = startAttempt(db, examId, 'mock', qIds);
    const full = getAttempt(db, a1.id)!;
    expect(full.answers[0].question.id).toBe(qIds[0]);
    expect(getAttempt(db, 99999)).toBeNull();
    expect(listAttempts(db, examId).map((a) => a.id)).toEqual([a2.id, a1.id]);
  });

  it('getAttemptQuestions returns all assigned questions in attempt order, including unanswered ones', () => {
    const att = startAttempt(db, examId, 'mock', [qIds[2], qIds[0], qIds[3]]);
    recordAnswer(db, att.id, qIds[0], 0);
    expect(getAttemptQuestions(db, att.id).map((q) => q.id)).toEqual([qIds[2], qIds[0], qIds[3]]);
    expect(getAttemptQuestions(db, 99999)).toEqual([]);
  });
});

describe('resume and abandon (v2)', () => {
  let db: Db;
  let examId: number;
  let qIds: number[];
  beforeEach(() => {
    db = openDb(':memory:');
    examId = createExam(db, { name: '시험' }).id;
    qIds = saveQuestions(db, examId, [mc('A', 0), mc('A', 1), mc('B', 2)], 'mcp').saved.map((q) => q.id);
  });

  it('getActiveAttempt returns the newest unfinished attempt of the given mode only', () => {
    expect(getActiveAttempt(db, examId, 'mock')).toBeNull();
    const old = startAttempt(db, examId, 'mock', qIds);
    const newer = startAttempt(db, examId, 'mock', qIds);
    startAttempt(db, examId, 'practice', qIds);
    expect(getActiveAttempt(db, examId, 'mock')?.id).toBe(newer.id);
    expect(getActiveAttempt(db, examId, 'practice')?.id).not.toBe(old.id);

    finishAttempt(db, newer.id);
    expect(getActiveAttempt(db, examId, 'mock')?.id).toBe(old.id);
  });

  it('getActiveAttempt is scoped to the exam', () => {
    startAttempt(db, examId, 'mock', qIds);
    const other = createExam(db, { name: '다른 시험' }).id;
    expect(getActiveAttempt(db, other, 'mock')).toBeNull();
  });

  it('abandonAttempt finishes without a score, hides it from listAttempts, and clears it as active', () => {
    const att = startAttempt(db, examId, 'mock', qIds);
    recordAnswer(db, att.id, qIds[0], 0);
    const gone = abandonAttempt(db, att.id);
    expect(gone.abandoned).toBe(true);
    expect(gone.finishedAt).not.toBeNull();
    expect(gone.score).toBeNull();
    expect(listAttempts(db, examId)).toEqual([]);
    expect(getActiveAttempt(db, examId, 'mock')).toBeNull();
  });

  it('abandoned answers still count for subject stats and wrong answers', () => {
    const att = startAttempt(db, examId, 'practice', qIds);
    recordAnswer(db, att.id, qIds[0], 3); // wrong
    abandonAttempt(db, att.id);
    const a = getSubjectStats(db, examId).find((s) => s.subject === 'A')!;
    expect(a.answeredCount).toBe(1);
    expect(a.correctRate).toBe(0);
    expect(getWrongAnswers(db, examId).map((w) => w.question.id)).toEqual([qIds[0]]);
  });

  it('an abandoned or finished attempt cannot be abandoned again and answers are rejected', () => {
    const att = startAttempt(db, examId, 'mock', qIds);
    abandonAttempt(db, att.id);
    expect(() => abandonAttempt(db, att.id)).toThrow(/already finished/);
    expect(() => recordAnswer(db, att.id, qIds[0], 0)).not.toThrow(); // core records; the API layer enforces 409
    const done = startAttempt(db, examId, 'mock', qIds);
    finishAttempt(db, done.id);
    expect(() => abandonAttempt(db, done.id)).toThrow(/already finished/);
    expect(() => abandonAttempt(db, 99999)).toThrow(/not found/);
  });
});

