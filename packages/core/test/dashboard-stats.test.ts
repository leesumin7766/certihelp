import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  createExam,
  getDashboardStats,
  recordAnswer,
  saveQuestions,
  startAttempt,
  todayInSeoul,
  type Db,
} from '../src/index';

let db: Db;
let uid = '';

const mc = (subject: string, n: number) => ({
  subject,
  type: 'multiple_choice',
  question: `${subject} 문제 ${n} ${Math.random()}`,
  choices: ['가', '나'],
  answer: 0,
});

describe('TC-CORE-24 dashboard learning stats', () => {
  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'stats-user@test.dev');
  });

  it('is empty for a new user', async () => {
    const s = await getDashboardStats(db, uid, todayInSeoul());
    expect(s.days).toHaveLength(7);
    expect(s.days.every((d) => d.answered === 0 && d.correctRate === null)).toBe(true);
    expect(s).toMatchObject({ totalAnswered: 0, totalQuestions: 0, weakSubjects: [], wrongCount: 0, wrongByExam: [] });
  });

  it('counts today, correct rates, weak subjects (min 5 answers) and wrong notes', async () => {
    const today = todayInSeoul();
    const exam = await createExam(db, uid, { name: '통계 학습 공간' });
    const { saved } = await saveQuestions(db, uid, exam.id, [
      ...Array.from({ length: 5 }, (_, i) => mc('데이터 모델링', i)),
      ...Array.from({ length: 5 }, (_, i) => mc('SQL 활용', i)),
      mc('기타', 1),
    ], 'api');
    const modeling = saved.filter((q) => q.subject === '데이터 모델링');
    const sql = saved.filter((q) => q.subject === 'SQL 활용');
    const attempt = await startAttempt(db, uid, exam.id, 'practice', saved.map((q) => q.id));
    // 데이터 모델링: 1 of 5 correct
    for (let i = 0; i < 5; i++) await recordAnswer(db, uid, attempt.id, modeling[i].id, i === 0 ? 0 : 1);
    // SQL 활용: 5 of 5 correct
    for (const q of sql) await recordAnswer(db, uid, attempt.id, q.id, 0);
    // the 기타 question is answered wrong once (subject has < 5 answers, so not a weak subject)
    await recordAnswer(db, uid, attempt.id, saved.find((q) => q.subject === '기타')!.id, 1);

    const s = await getDashboardStats(db, uid, today);
    expect(s.days[6]).toMatchObject({ date: today, answered: 11, correct: 6 });
    expect(s.days[6].correctRate).toBeCloseTo(6 / 11);
    expect(s.days.slice(0, 6).every((d) => d.answered === 0)).toBe(true);
    expect(s.totalAnswered).toBe(11);
    expect(s.totalQuestions).toBe(11);
    // lowest rate first; SQL 활용 (5 of 5) is listed too, 기타 (1 answer) is below the minimum
    expect(s.weakSubjects).toEqual([
      { subject: '데이터 모델링', answered: 5, correctRate: 0.2 },
      { subject: 'SQL 활용', answered: 5, correctRate: 1 },
    ]);
    // wrong notes: 4 modeling answers + the 기타 answer
    expect(s.wrongCount).toBe(5);
    expect(s.wrongByExam).toEqual([{ examId: exam.id, name: '통계 학습 공간', count: 5 }]);
  });

  it('a user never sees another user\'s answers', async () => {
    const other = await createTestUser(db, 'stats-other@test.dev');
    const exam = await createExam(db, other, { name: '남의 공간' });
    const { saved } = await saveQuestions(db, other, exam.id, [mc('A', 1)], 'api');
    const attempt = await startAttempt(db, other, exam.id, 'practice', [saved[0].id]);
    await recordAnswer(db, other, attempt.id, saved[0].id, 1);
    const s = await getDashboardStats(db, uid, todayInSeoul());
    expect(s.totalAnswered).toBe(0);
    expect(s.wrongCount).toBe(0);
  });
});
