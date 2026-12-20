import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import { answeredCountByExam, createExam, createGoal, finishAttempt, listGoals, recordAnswer, saveQuestions, startAttempt, type Db } from '../src/index';

const TODAY = '2026-12-20';

describe('TC-CORE-25 goal progress uses the target, not the bank alone', () => {
  let db: Db;
  let uid: string;
  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'progress-owner@test.dev');
  });

  it('10 answered questions of a 정보처리기사 goal show 10 of 300, not 100%', async () => {
    const { examId } = await createGoal(db, uid, { certSlug: 'info-processing-engineer', targetDate: '2027-02-01' }, TODAY);
    const qs = await saveQuestions(
      db,
      uid,
      examId!,
      Array.from({ length: 10 }, (_, i) => ({ subject: '소프트웨어 설계', type: 'multiple_choice', question: `문제 ${i}`, choices: ['a', 'b'], answer: 0 })),
      'mcp',
    );
    const attempt = await startAttempt(db, uid, examId!, 'practice', qs.saved.map((q) => q.id));
    for (const q of qs.saved) await recordAnswer(db, uid, attempt.id, q.id, 0);
    await finishAttempt(db, uid, attempt.id);

    const [goal] = await listGoals(db, uid, TODAY);
    expect(goal.progress).toMatchObject({ answered: 10, bankSize: 10, target: 300, denominator: 300, bankShort: true });
    expect(goal.progress.ratio).toBeCloseTo(10 / 300);
    expect(goal.answeredCount).toBe(10);
    expect((await answeredCountByExam(db, uid)).get(examId!)).toBe(10);
  });

  it('a goal with no study space has an empty bank and a 0 ratio', async () => {
    await createGoal(db, uid, { certSlug: 'info-processing-engineer', targetDate: '2027-02-01', createStudySpace: false }, TODAY);
    const [goal] = await listGoals(db, uid, TODAY);
    expect(goal.progress).toMatchObject({ answered: 0, bankSize: 0, target: 300, ratio: 0 });
  });

  it('an unlinked study space with no certification counts against a target of 100', async () => {
    const exam = await createExam(db, uid, { name: '연습장' });
    await saveQuestions(db, uid, exam.id, [{ subject: 'A', type: 'multiple_choice', question: 'q', choices: ['a', 'b'], answer: 0 }], 'mcp');
    expect((await answeredCountByExam(db, uid)).get(exam.id)).toBeUndefined();
  });
});
