import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  addDays,
  allocate,
  buildStudyPlan,
  createGoal,
  finishAttempt,
  mondayOf,
  planWeeks,
  recordAnswer,
  saveQuestions,
  startAttempt,
  subjectWeight,
  todayInSeoul,
  weeklyQuestionTargets,
  type Db,
} from '../src/index';

const TODAY = '2026-12-22'; // a Tuesday; the current week is 12.21 (Mon) ~ 12.27 (Sun)

describe('TC-CORE-PLAN week boundaries (Mon–Sun)', () => {
  it('the week of a date starts on the Monday before it (Sunday belongs to the week that began the Monday before)', () => {
    expect(mondayOf('2026-12-21')).toBe('2026-12-21'); // Monday
    expect(mondayOf('2026-12-22')).toBe('2026-12-21'); // Tuesday
    expect(mondayOf('2026-12-27')).toBe('2026-12-21'); // Sunday ends the week
    expect(mondayOf('2026-12-28')).toBe('2026-12-28'); // next Monday starts a new week
  });

  it('eight weeks away: eight weeks, the last two are final (실전 대비), the first is the current week', () => {
    const spans = planWeeks(TODAY, '2027-02-16');
    expect(spans).toHaveLength(8);
    expect(spans[0]).toEqual({ start: '2026-12-21', end: '2026-12-27', kind: 'study' });
    expect(spans[5].kind).toBe('study');
    expect(spans[6]).toEqual({ start: '2027-02-01', end: '2027-02-07', kind: 'final' });
    expect(spans[7]).toEqual({ start: '2027-02-08', end: '2027-02-14', kind: 'final' });
  });

  it('the exam week itself is not a plan week', () => {
    // Target Monday 2027-01-04: the week of 01-04 is the exam week, so the plan ends with the week of 12.28.
    const spans = planWeeks(TODAY, '2027-01-04');
    expect(spans.at(-1)!.start).toBe('2026-12-28');
  });

  it('three weeks or fewer: one final week, not two', () => {
    const kinds = planWeeks('2026-12-22', '2027-01-12').map((s) => s.kind);
    expect(kinds).toEqual(['study', 'study', 'final']);
    const three = planWeeks('2026-12-22', '2027-01-06').map((s) => s.kind);
    expect(three).toEqual(['study', 'final']);
    expect(planWeeks('2026-12-22', '2027-01-26').map((s) => s.kind).filter((k) => k === 'final')).toHaveLength(2);
  });

  it('a goal within seven days gets a single final week (the current one)', () => {
    expect(planWeeks(TODAY, '2026-12-28')).toEqual([{ start: '2026-12-21', end: '2026-12-27', kind: 'final' }]);
    expect(planWeeks(TODAY, '2026-12-22')).toEqual([{ start: '2026-12-21', end: '2026-12-27', kind: 'final' }]);
  });

  it('a goal in the past has no weeks', () => {
    expect(planWeeks(TODAY, '2026-12-01')).toEqual([]);
  });
});

describe('TC-CORE-PLAN targets (weighting and rounding)', () => {
  it('the weekly targets add up to exactly the remaining questions: ceil(remaining ÷ remaining weeks)', () => {
    const targets = weeklyQuestionTargets(100, 6);
    expect(targets.reduce((a, b) => a + b, 0)).toBe(100);
    expect(targets[0]).toBe(Math.ceil(100 / 6));
    expect(weeklyQuestionTargets(0, 3)).toEqual([0, 0, 0]);
    expect(weeklyQuestionTargets(10, 0)).toEqual([]);
  });

  it('allocate splits a total by weight and keeps the sum exact', () => {
    expect(allocate(10, [1, 1, 1])).toEqual([4, 3, 3]);
    expect(allocate(12, [20, 20, 20, 20, 20])).toEqual([3, 3, 2, 2, 2]);
    expect(allocate(0, [1, 2])).toEqual([0, 0]);
    expect(allocate(9, [1, 2]).reduce((a, b) => a + b, 0)).toBe(9);
  });

  it('a subject below 60% correct gets 1.5 times its weight; without a rate the question count alone counts', () => {
    expect(subjectWeight(20, 0.4)).toBe(30);
    expect(subjectWeight(20, 0.6)).toBe(20);
    expect(subjectWeight(20, null)).toBe(20);
    expect(subjectWeight(null, null)).toBe(1);
  });
});

let db: Db;
let uid = '';

describe('TC-CORE-PLAN buildStudyPlan (정보처리기사 goal)', () => {
  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'plan-owner@test.dev');
  });

  it('a goal eight weeks away: eight weeks, subject targets from the certification counts, final weeks with mocks', async () => {
    const { goal } = await createGoal(db, uid, { certSlug: 'info-processing-engineer', targetDate: '2027-02-16', createStudySpace: true }, TODAY);
    const plan = (await buildStudyPlan(db, uid, goal.id, TODAY))!;
    expect(plan.status).toBe('ok');
    expect(plan.target).toBe(300);
    expect(plan.weeks).toHaveLength(8);
    expect(plan.weeks[0]).toMatchObject({ label: '1주차 12.21~12.27', kind: 'study', current: true });
    expect(plan.weeks[0].targets.map((t) => t.subject)).toEqual([
      '소프트웨어 설계', '소프트웨어 개발', '데이터베이스 구축', '프로그래밍 언어 활용', '정보시스템 구축관리',
    ]);
    // 300 questions over six normal weeks: 50 a week, split evenly over five subjects of equal count.
    const week1 = plan.weeks[0].targets.reduce((a, t) => a + t.questions, 0);
    expect(week1).toBe(50);
    expect(plan.weeks[0].targets.map((t) => t.questions)).toEqual([10, 10, 10, 10, 10]);
    expect(plan.weeks[6]).toMatchObject({ kind: 'final', mockTarget: 2, targets: [] });
    expect(plan.weeks[7]).toMatchObject({ kind: 'final', mockTarget: 2 });
    expect(plan.weeks.filter((w) => w.current)).toHaveLength(1);
  });

  it('answering questions this week updates the done counts of the current week (answered and per subject)', async () => {
    const today = todayInSeoul();
    const { goal, examId } = await createGoal(db, uid, { certSlug: 'info-processing-engineer', targetDate: addDays(today, 56), createStudySpace: true }, today);
    const raws = ['소프트웨어 설계', '데이터베이스 구축'].flatMap((s) =>
      Array.from({ length: 3 }, (_, n) => ({
        subject: s, type: 'multiple_choice', question: `${s} ${n}`, choices: ['가', '나'], answer: 0,
      })),
    );
    const ids = (await saveQuestions(db, uid, examId!, raws, 'mcp')).saved.map((q) => q.id);
    const before = (await buildStudyPlan(db, uid, goal.id, today))!.weeks.find((w) => w.current)!;
    expect(before.done.answered).toBe(0);

    // Four answers now: two in 소프트웨어 설계, two in 데이터베이스 구축 (the second attempt answers the rest).
    const att = await startAttempt(db, uid, examId!, 'practice', [ids[0], ids[1], ids[3], ids[4]]);
    for (const id of [ids[0], ids[1], ids[3], ids[4]]) await recordAnswer(db, uid, att.id, id, 0);
    await finishAttempt(db, uid, att.id);

    const after = (await buildStudyPlan(db, uid, goal.id, today))!;
    const cur = after.weeks.find((w) => w.current)!;
    expect(cur.done.answered).toBe(4);
    expect(cur.targets.find((t) => t.subject === '소프트웨어 설계')!.done).toBe(2);
    expect(cur.targets.find((t) => t.subject === '데이터베이스 구축')!.done).toBe(2);
    expect(cur.targets.find((t) => t.subject === '프로그래밍 언어 활용')!.done).toBe(0);
  });

  it('a subject below 60% correct gets 1.5 times the share of the others in the weekly targets', async () => {
    const today = todayInSeoul();
    const { goal, examId } = await createGoal(db, uid, { certSlug: 'info-processing-engineer', targetDate: addDays(today, 56), createStudySpace: true }, today);
    const ids = (await saveQuestions(db, uid, examId!, [1, 2, 3].map((n) => ({
      subject: '소프트웨어 설계', type: 'multiple_choice', question: `가중 ${n}`, choices: ['가', '나'], answer: 0,
    })), 'mcp')).saved.map((q) => q.id);
    // Three wrong answers: 소프트웨어 설계 has a correct rate of 0%, below 60%.
    const att = await startAttempt(db, uid, examId!, 'practice', ids);
    for (const id of ids) await recordAnswer(db, uid, att.id, id, 1);
    await finishAttempt(db, uid, att.id);

    const plan = (await buildStudyPlan(db, uid, goal.id, today))!;
    expect(plan.remaining).toBe(297);
    const first = plan.weeks[0];
    // Weekly target ceil(297 ÷ 6) = 50. Weights 30 (weak) and 20 ×4 = 110: 50 × 30/110 = 13.6, 50 × 20/110 = 9.1 each.
    const byName = Object.fromEntries(first.targets.map((t) => [t.subject, t.questions]));
    expect(byName['소프트웨어 설계']).toBe(14);
    expect(byName['소프트웨어 개발']).toBe(9);
    expect(byName['데이터베이스 구축']).toBe(9);
    expect(first.targets.reduce((sum, t) => sum + t.questions, 0)).toBe(50);
  });

  it('a goal within seven days is a single final week', async () => {
    const { goal } = await createGoal(db, uid, { certSlug: 'info-processing-engineer', targetDate: '2026-12-27', createStudySpace: true }, TODAY);
    const plan = (await buildStudyPlan(db, uid, goal.id, TODAY))!;
    expect(plan.weeks).toHaveLength(1);
    expect(plan.weeks[0]).toMatchObject({ kind: 'final', mockTarget: 2, current: true });
  });

  it('a goal whose date has passed: status past, no weeks', async () => {
    const { goal } = await createGoal(db, uid, { certSlug: 'info-processing-engineer', targetDate: '2026-12-30', createStudySpace: true }, '2026-12-01');
    const plan = (await buildStudyPlan(db, uid, goal.id, '2027-01-05'))!;
    expect(plan.status).toBe('past');
    expect(plan.weeks).toEqual([]);
    expect(plan.message).toContain('지났습니다');
  });

  it('another user’s goal is not found', async () => {
    const other = await createTestUser(db, 'plan-other@test.dev');
    const { goal } = await createGoal(db, uid, { certSlug: 'info-processing-engineer', targetDate: '2027-02-16', createStudySpace: true }, TODAY);
    expect(await buildStudyPlan(db, other, goal.id, TODAY)).toBeNull();
  });
});
