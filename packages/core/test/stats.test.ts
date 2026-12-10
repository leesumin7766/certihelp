import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import { createExam, saveQuestions, startAttempt, recordAnswer, getSubjectStats, type Db } from '../src/index';

let uid = '';

const mc = (subject: string, answer: number) => ({
  subject, type: 'multiple_choice', question: `${subject}-${answer}-${Math.random()}`, choices: ['a', 'b'], answer,
});

describe('TC-CORE-08 subject stats', () => {
  let db: Db;
  let examId: number;
  let ids: number[];
  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'owner@test.dev');
    examId = (await createExam(db, uid, { name: '시험' })).id;
    // A: q0, q1, q2 ; B: q3
    ids = (await saveQuestions(db, uid, examId, [mc('A', 0), mc('A', 0), mc('A', 0), mc('B', 1)], 'mcp')).saved.map((q) => q.id);
  });

  it('reports question count, answered count and correct rate per subject', async () => {
    const a1 = await startAttempt(db, uid, examId, 'practice', ids);
    await recordAnswer(db, uid, a1.id, ids[0], 0); // A correct
    await recordAnswer(db, uid, a1.id, ids[1], 1); // A wrong
    await recordAnswer(db, uid, a1.id, ids[3], 1); // B correct

    const a2 = await startAttempt(db, uid, examId, 'practice', [ids[0], ids[1]]);
    await recordAnswer(db, uid, a2.id, ids[1], 0); // A correct (second attempt on q1)

    const stats = await getSubjectStats(db, uid, examId);
    expect(stats).toEqual([
      { subject: 'A', questionCount: 3, answeredCount: 2, correctRate: 2 / 3 },
      { subject: 'B', questionCount: 1, answeredCount: 1, correctRate: 1 },
    ]);
  });

  it('correctRate is null for a subject with no recorded answers', async () => {
    const stats = await getSubjectStats(db, uid, examId);
    expect(stats.every((s) => s.answeredCount === 0 && s.correctRate === null)).toBe(true);
    expect(stats.map((s) => s.questionCount)).toEqual([3, 1]);
  });
});
