import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  buildMockPlan,
  createExam,
  createGoal,
  recordAnswer,
  saveQuestions,
  scaledMinutes,
  shortSubjects,
  startAttempt,
  type Db,
} from '../src/index';

const TODAY = '2026-12-20';
const SUBJECTS = ['소프트웨어 설계', '소프트웨어 개발', '데이터베이스 구축', '프로그래밍 언어 활용', '정보시스템 구축관리'];

const mc = (subject: string, n: number) => ({
  subject,
  type: 'multiple_choice',
  question: `${subject} 문제 ${n}`,
  choices: ['가', '나', '다', '라'],
  answer: 0,
});

let db: Db;
let uid = '';

/** A study space linked to 정보처리기사 (five subjects of 20 questions, 150 minutes). */
async function linkedSpace(): Promise<number> {
  const { examId } = await createGoal(db, uid, { certSlug: 'info-processing-engineer', targetDate: '2027-03-01', createStudySpace: true }, TODAY);
  return examId!;
}

describe('TC-CORE-MOCK mock plan (real format)', () => {
  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'mock-plan@test.dev');
  });

  it('orders the questions by the certification subject order, not by insertion order', async () => {
    const examId = await linkedSpace();
    // Insert in reverse subject order, two questions per subject.
    const raws = [...SUBJECTS].reverse().flatMap((s) => [mc(s, 1), mc(s, 2)]);
    await saveQuestions(db, uid, examId, raws, 'mcp');

    const plan = await buildMockPlan(db, uid, examId, 'full');
    expect(plan.questionIds).toHaveLength(10);
    const rows = await db.execute({
      sql: `SELECT id, subject FROM questions WHERE id IN (${plan.questionIds.map(() => '?').join(',')})`,
      args: plan.questionIds,
    });
    const subjectOf = new Map(rows.rows.map((r) => [Number(r.id), String(r.subject)]));
    const subjectsInPlanOrder = plan.questionIds.map((id) => subjectOf.get(id));
    expect(subjectsInPlanOrder).toEqual(SUBJECTS.flatMap((s) => [s, s]));
  });

  it('full takes the certification count per subject and the certification time limit', async () => {
    const examId = await linkedSpace();
    const raws = SUBJECTS.flatMap((s, i) => Array.from({ length: i === 0 ? 25 : 22 }, (_, n) => mc(s, n + 1)));
    await saveQuestions(db, uid, examId, raws, 'mcp');
    const plan = await buildMockPlan(db, uid, examId, 'full');
    expect(plan.perSubject).toEqual([
      { subject: SUBJECTS[0], wanted: 20, available: 25, picked: 20 },
      { subject: SUBJECTS[1], wanted: 20, available: 22, picked: 20 },
      { subject: SUBJECTS[2], wanted: 20, available: 22, picked: 20 },
      { subject: SUBJECTS[3], wanted: 20, available: 22, picked: 20 },
      { subject: SUBJECTS[4], wanted: 20, available: 22, picked: 20 },
    ]);
    expect(plan.questionIds).toHaveLength(100);
    expect(plan.timeLimitMin).toBe(150);
    expect(shortSubjects(plan)).toEqual([]);
  });

  it('reports shortages per subject when a subject has fewer questions than the certification asks for', async () => {
    const examId = await linkedSpace();
    const raws = [
      ...Array.from({ length: 12 }, (_, n) => mc('데이터베이스 구축', n + 1)),
      ...SUBJECTS.filter((s) => s !== '데이터베이스 구축').flatMap((s) => Array.from({ length: 20 }, (_, n) => mc(s, n + 1))),
    ];
    await saveQuestions(db, uid, examId, raws, 'mcp');
    const plan = await buildMockPlan(db, uid, examId, 'full');
    const db12 = plan.perSubject.find((p) => p.subject === '데이터베이스 구축')!;
    expect(db12).toEqual({ subject: '데이터베이스 구축', wanted: 20, available: 12, picked: 12 });
    expect(shortSubjects(plan)).toEqual([db12]);
    expect(plan.questionIds).toHaveLength(92);
  });

  it('quick takes five per subject and scales the time: 150 min × 25 ÷ 100 = 38 min', async () => {
    const examId = await linkedSpace();
    await saveQuestions(db, uid, examId, SUBJECTS.flatMap((s) => Array.from({ length: 8 }, (_, n) => mc(s, n + 1))), 'mcp');
    const plan = await buildMockPlan(db, uid, examId, 'quick');
    expect(plan.perSubject.every((p) => p.wanted === 5 && p.picked === 5)).toBe(true);
    expect(plan.questionIds).toHaveLength(25);
    expect(plan.timeLimitMin).toBe(38);
  });

  it('the quick time never goes below the minimum, and the scaling helper rounds', () => {
    expect(scaledMinutes(150, 1, 100)).toBe(10);
    expect(scaledMinutes(150, 25, 100)).toBe(38);
    expect(scaledMinutes(150, 20, 100)).toBe(30);
  });

  it('prefers questions the study space has answered least, random among ties', async () => {
    const examId = await linkedSpace();
    const raws = Array.from({ length: 25 }, (_, n) => mc(SUBJECTS[0], n + 1));
    const ids = (await saveQuestions(db, uid, examId, raws, 'mcp')).saved.map((q) => q.id);
    // Answer the first five questions once each, in a finished attempt.
    const att = await startAttempt(db, uid, examId, 'practice', ids.slice(0, 5));
    for (const id of ids.slice(0, 5)) await recordAnswer(db, uid, att.id, id, 0);

    for (let round = 0; round < 10; round++) {
      const plan = await buildMockPlan(db, uid, examId, 'full');
      expect(plan.questionIds).toHaveLength(20);
      // 20 are picked from the 20 never-answered questions: none of the five answered ones.
      expect(plan.questionIds.some((id) => ids.slice(0, 5).includes(id))).toBe(false);
    }
  });

  it('an unlinked study space: full is up to 100 random questions with the study space time limit', async () => {
    const examId = (await createExam(db, uid, { name: '일반 시험', timeLimitMin: 60 })).id;
    const ids = (await saveQuestions(db, uid, examId, Array.from({ length: 30 }, (_, n) => mc('일반', n + 1)), 'mcp')).saved.map((q) => q.id);
    const full = await buildMockPlan(db, uid, examId, 'full');
    expect(full.linked).toBe(false);
    expect(full.perSubject).toEqual([]);
    expect([...full.questionIds].sort((a, b) => a - b)).toEqual([...ids].sort((a, b) => a - b));
    expect(full.timeLimitMin).toBe(60);
  });

  it('an unlinked study space: quick is 20 random questions with the time scaled from 100', async () => {
    const examId = (await createExam(db, uid, { name: '일반 시험', timeLimitMin: 60 })).id;
    await saveQuestions(db, uid, examId, Array.from({ length: 30 }, (_, n) => mc('일반', n + 1)), 'mcp');
    const quick = await buildMockPlan(db, uid, examId, 'quick');
    expect(quick.questionIds).toHaveLength(20);
    expect(quick.timeLimitMin).toBe(12);
  });

  it('a study space with no questions gets an empty plan', async () => {
    const examId = await linkedSpace();
    const plan = await buildMockPlan(db, uid, examId, 'full');
    expect(plan.questionIds).toEqual([]);
    expect(plan.perSubject.every((p) => p.available === 0 && p.picked === 0)).toBe(true);
  });
});

describe('TC-CORE-MOCK questions outside the certification subjects', () => {
  it('a linked study space still uses questions whose subject the certification does not list, after its own subjects', async () => {
    const db = await createTestDb();
    const uid = await createTestUser(db, 'mock-extra@test.dev');
    const examId = (await createGoal(db, uid, { certSlug: 'info-processing-engineer', targetDate: '2027-03-01', createStudySpace: true }, TODAY)).examId!;
    await saveQuestions(db, uid, examId, [mc('데이터베이스', 1), mc('데이터베이스', 2), mc('운영체제', 1), mc(SUBJECTS[0], 1)], 'mcp');
    const plan = await buildMockPlan(db, uid, examId, 'full');
    expect(plan.questionIds).toHaveLength(4);
    // The certification's five subjects come first (the empty ones are listed too), then the extra subjects in name order.
    expect(plan.perSubject.map((p) => p.subject)).toEqual([...SUBJECTS, '데이터베이스', '운영체제']);
    const extra = plan.perSubject.slice(SUBJECTS.length);
    expect(extra.every((p) => p.wanted === p.available && p.picked === p.available)).toBe(true);
    const rows = await db.execute({
      sql: `SELECT id, subject FROM questions WHERE id IN (${plan.questionIds.map(() => '?').join(',')})`,
      args: plan.questionIds,
    });
    const subjectOf = new Map(rows.rows.map((r) => [Number(r.id), String(r.subject)]));
    expect(plan.questionIds.map((id) => subjectOf.get(id))).toEqual([SUBJECTS[0], '데이터베이스', '데이터베이스', '운영체제']);
    // Every certification subject is short (20 asked, 0 or 1 there); the extra subjects ask for what they have.
    expect(shortSubjects(plan).map((p) => p.subject)).toEqual(SUBJECTS);
  });
});
