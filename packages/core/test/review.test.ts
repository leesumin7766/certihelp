import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  addDays,
  buildDailySet,
  createExam,
  dailySetDoneOn,
  finishAttempt,
  recordAnswer,
  reviewQueue,
  reviewState,
  saveQuestions,
  startAttempt,
  todayInSeoul,
  type AnswerPoint,
  type Db,
} from '../src/index';

const p = (isCorrect: boolean, answeredOn: string): AnswerPoint => ({ isCorrect, answeredOn });
const D = '2026-12-20';

describe('TC-CORE-REVIEW reviewState (spaced review transitions)', () => {
  it('a question never answered is not in the queue', () => {
    expect(reviewState([])).toBeNull();
  });

  it('latest answer wrong: due the day after it', () => {
    expect(reviewState([p(false, D)])).toEqual({ reason: 'wrong', dueOn: '2026-12-21' });
    expect(reviewState([p(true, '2026-12-01'), p(false, D)])).toEqual({ reason: 'wrong', dueOn: '2026-12-21' });
  });

  it('correct after a wrong answer: streak 1 is due +3 days, streak 2 due +7 days', () => {
    expect(reviewState([p(false, '2026-12-10'), p(true, D)])).toEqual({ reason: 'recheck', dueOn: '2026-12-23' });
    expect(reviewState([p(false, '2026-12-10'), p(true, '2026-12-12'), p(true, D)])).toEqual({
      reason: 'recheck',
      dueOn: '2026-12-27',
    });
  });

  it('three correct answers in a row since the last wrong one: mastered, not in the queue', () => {
    expect(reviewState([p(false, '2026-12-01'), p(true, '2026-12-05'), p(true, '2026-12-10'), p(true, D)])).toBeNull();
  });

  it('a question only ever answered correctly is not in the queue', () => {
    expect(reviewState([p(true, '2026-12-01'), p(true, D)])).toBeNull();
  });

  it('a streak is counted from the latest wrong answer only', () => {
    // wrong, correct, correct, wrong, correct: the streak is 1 since the last wrong answer
    expect(
      reviewState([p(false, '2026-12-01'), p(true, '2026-12-02'), p(true, '2026-12-03'), p(false, '2026-12-04'), p(true, D)]),
    ).toEqual({ reason: 'recheck', dueOn: '2026-12-23' });
  });
});

let db: Db;
let uid = '';

const mc = (subject: string, n: number) => ({
  subject,
  type: 'multiple_choice',
  question: `${subject} 문제 ${n}`,
  choices: ['가', '나', '다', '라'],
  answer: 0,
});

/** Records one answer in a fresh practice attempt and moves its answer date to `onDate` (Seoul). */
async function answerOn(examId: number, qid: number, correct: boolean, onDate: string) {
  const att = await startAttempt(db, uid, examId, 'practice', [qid]);
  await recordAnswer(db, uid, att.id, qid, correct ? 0 : 1);
  await finishAttempt(db, uid, att.id);
  const at = new Date(`${onDate}T12:00:00+09:00`).toISOString();
  await db.execute({ sql: 'UPDATE attempt_answers SET answered_at = ? WHERE attempt_id = ?', args: [at, att.id] });
}

describe('TC-CORE-REVIEW reviewQueue and buildDailySet', () => {
  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'review@test.dev');
  });

  it('reviewQueue lists the questions whose review is due, most overdue first; never answered and mastered ones are left out', async () => {
    const examId = (await createExam(db, uid, { name: '복습', subjects: ['A', 'B'] })).id;
    const qs = (await saveQuestions(db, uid, examId, [mc('A', 1), mc('A', 2), mc('B', 3), mc('B', 4), mc('A', 5)], 'mcp')).saved;
    const today = todayInSeoul();
    const yesterday = addDays(today, -1);
    // q0 wrong 3 days ago: due 2 days ago (overdue 2). q1 wrong yesterday: due today (overdue 0).
    await answerOn(examId, qs[0].id, false, addDays(today, -3));
    await answerOn(examId, qs[1].id, false, yesterday);
    // q2 wrong long ago, then right once (streak 1, due +3 from the right answer): right 5 days ago -> due 2 days ago
    await answerOn(examId, qs[2].id, false, addDays(today, -9));
    await answerOn(examId, qs[2].id, true, addDays(today, -5));
    // q3 answered right only: never in the queue.
    await answerOn(examId, qs[3].id, true, yesterday);
    // q4 wrong today: due tomorrow, not in today's queue.
    await answerOn(examId, qs[4].id, false, today);

    const queue = await reviewQueue(db, uid, examId, today);
    expect(queue.map((i) => [i.questionId, i.overdueDays, i.reason])).toEqual([
      [qs[0].id, 2, 'wrong'],
      [qs[2].id, 2, 'recheck'],
      [qs[1].id, 0, 'wrong'],
    ]);
  });

  it('buildDailySet: at most half review items, then weak subjects, then new questions in subject order; no duplicates; size 20', async () => {
    const examId = (await createExam(db, uid, { name: '연습', subjects: ['A', 'B'] })).id;
    const qs = (await saveQuestions(db, uid, examId, [
      ...Array.from({ length: 15 }, (_, n) => mc('A', n + 1)),
      ...Array.from({ length: 15 }, (_, n) => mc('B', n + 1)),
    ], 'mcp')).saved;
    const today = todayInSeoul();
    // 12 wrong answers yesterday (due today): review is capped at half of 20.
    for (const q of qs.slice(0, 12)) await answerOn(examId, q.id, false, addDays(today, -1));
    // Subject B: three answers, all wrong (weak, correct rate 0 with at least 3 answers), answered today (not due).
    for (const q of qs.slice(15, 18)) await answerOn(examId, q.id, false, today);

    const set = await buildDailySet(db, uid, examId, today);
    expect(set.questionIds).toHaveLength(20);
    expect(new Set(set.questionIds).size).toBe(20);
    expect(set.breakdown.review).toBe(10);
    expect(set.breakdown.review + set.breakdown.weak + set.breakdown.fresh + set.breakdown.other).toBe(20);
    expect(set.breakdown.weak).toBeGreaterThan(0);
    expect(set.breakdown.weak).toBeLessThanOrEqual(6);
    // The review items come first, and they are the wrong ones of yesterday.
    const reviewIds = set.questionIds.slice(0, 10);
    expect(reviewIds.every((id) => qs.slice(0, 12).some((q) => q.id === id))).toBe(true);
  });

  it('buildDailySet: new questions are spread across the subjects in order when there is no history', async () => {
    const examId = (await createExam(db, uid, { name: '새 문제', subjects: ['A', 'B', 'C'] })).id;
    await saveQuestions(db, uid, examId, [
      ...Array.from({ length: 8 }, (_, n) => mc('A', n + 1)),
      ...Array.from({ length: 8 }, (_, n) => mc('B', n + 1)),
      ...Array.from({ length: 8 }, (_, n) => mc('C', n + 1)),
    ], 'mcp');
    const set = await buildDailySet(db, uid, examId, todayInSeoul(), 9);
    expect(set.breakdown).toEqual({ review: 0, weak: 0, fresh: 9, other: 0 });
    const subjects = await db.execute({
      sql: `SELECT subject FROM questions WHERE id IN (${set.questionIds.map(() => '?').join(',')})`,
      args: set.questionIds,
    });
    const counts = new Map<string, number>();
    for (const r of subjects.rows) counts.set(String(r.subject), (counts.get(String(r.subject)) ?? 0) + 1);
    expect([...counts.values()].sort()).toEqual([3, 3, 3]);
  });

  it('buildDailySet is deterministic for the same day and differs between days', async () => {
    const examId = (await createExam(db, uid, { name: '결정적', subjects: ['A'] })).id;
    await saveQuestions(db, uid, examId, Array.from({ length: 40 }, (_, n) => mc('A', n + 1)), 'mcp');
    const day = '2026-12-20';
    const first = await buildDailySet(db, uid, examId, day);
    const again = await buildDailySet(db, uid, examId, day);
    expect(again.questionIds).toEqual(first.questionIds);
    const nextDay = await buildDailySet(db, uid, examId, '2026-12-21');
    expect(nextDay.questionIds).not.toEqual(first.questionIds);
    expect(first.questionIds).toHaveLength(20);
  });

  it('buildDailySet returns fewer than 20 when the bank is smaller, and an empty set for an empty bank', async () => {
    const examId = (await createExam(db, uid, { name: '작은 은행', subjects: ['A'] })).id;
    expect((await buildDailySet(db, uid, examId, todayInSeoul())).questionIds).toEqual([]);
    await saveQuestions(db, uid, examId, [mc('A', 1), mc('A', 2), mc('A', 3)], 'mcp');
    const set = await buildDailySet(db, uid, examId, todayInSeoul());
    expect(set.questionIds).toHaveLength(3);
    expect(new Set(set.questionIds).size).toBe(3);
  });

  it('dailySetDoneOn is true once a daily attempt is finished today, and not for other kinds', async () => {
    const examId = (await createExam(db, uid, { name: '완료', subjects: ['A'] })).id;
    const qs = (await saveQuestions(db, uid, examId, [mc('A', 1), mc('A', 2)], 'mcp')).saved;
    const today = todayInSeoul();
    expect(await dailySetDoneOn(db, uid, examId, today)).toBe(false);
    const plain = await startAttempt(db, uid, examId, 'practice', [qs[0].id]);
    await finishAttempt(db, uid, plain.id);
    expect(await dailySetDoneOn(db, uid, examId, today)).toBe(false);
    const daily = await startAttempt(db, uid, examId, 'practice', [qs[1].id], { kind: 'daily' });
    expect(await dailySetDoneOn(db, uid, examId, today)).toBe(false);
    await finishAttempt(db, uid, daily.id);
    expect(await dailySetDoneOn(db, uid, examId, today)).toBe(true);
    expect(await dailySetDoneOn(db, uid, examId, addDays(today, 1))).toBe(false);
  });
});
