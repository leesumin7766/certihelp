import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  buildIcsCalendar,
  createExamSession,
  createGoal,
  dismissGoalDateNotice,
  getCertificationBySlug,
  goalEvent,
  linkPredictedGoals,
  listCalendarFeedEvents,
  listGoals,
  predictedKey,
  sessionEvents,
  type Db,
} from '../src/index';

const TODAY = '2026-12-20';
const SOURCE = 'https://www.dataq.or.kr/x';
let db: Db;
let sqldId = 0;
let uid = '';
let other = '';

async function seedLastYear() {
  await createExamSession(
    db,
    sqldId,
    { year: 2026, round: 1, stage: 'single', regStart: '2025-12-10', regEnd: '2025-12-30', examStart: '2026-01-24', examEnd: '2026-01-24', resultDate: null, source: 'manual', sourceUrl: SOURCE },
    TODAY,
  );
}

async function official2027(examStart: string) {
  return createExamSession(
    db,
    sqldId,
    { year: 2027, round: 1, stage: 'single', regStart: null, regEnd: null, examStart, examEnd: examStart, resultDate: null, source: 'manual', sourceUrl: SOURCE },
    TODAY,
  );
}

describe('TC-CORE-33 goals on predicted rounds', () => {
  beforeEach(async () => {
    db = await createTestDb();
    sqldId = (await getCertificationBySlug(db, 'sqld'))!.id;
    uid = await createTestUser(db, 'pred-owner@test.dev');
    other = await createTestUser(db, 'pred-other@test.dev');
    await seedLastYear();
  });

  it('a goal on a predicted round waits: target is the predicted date, session null, pred_* set', async () => {
    const key = predictedKey(sqldId, 2027, 1, 'single');
    const { goal, examId } = await createGoal(db, uid, { certSlug: 'sqld', predictedKey: key, createStudySpace: true }, TODAY);
    expect(goal.sessionId).toBeNull();
    expect(goal.targetDate).toBe('2027-01-23');
    expect(goal.predYear).toBe(2027);
    expect(goal.predRound).toBe(1);
    expect(goal.predStage).toBe('single');
    expect(examId).not.toBeNull();
    const [view] = await listGoals(db, uid, TODAY);
    expect(view.predicted).toEqual({ year: 2027, round: 1, stage: 'single' });
    expect(view.daysLeft).toBe(34);
  });

  it('choosing a predicted round after the official one exists makes a linked goal', async () => {
    await official2027('2027-01-30');
    const { goal } = await createGoal(db, uid, { certSlug: 'sqld', predictedKey: predictedKey(sqldId, 2027, 1, 'single') }, TODAY);
    expect(goal.sessionId).not.toBeNull();
    expect(goal.targetDate).toBe('2027-01-30');
    expect(goal.predYear).toBeNull();
  });

  it('rejects an unknown predicted round and a key of another certification', async () => {
    await expect(
      createGoal(db, uid, { certSlug: 'sqld', predictedKey: predictedKey(sqldId, 2031, 3, 'single') }, TODAY),
    ).rejects.toThrow('선택한 예상 회차를 찾을 수 없습니다');
    await expect(
      createGoal(db, uid, { certSlug: 'sqld', predictedKey: predictedKey(sqldId + 99, 2027, 1, 'single') }, TODAY),
    ).rejects.toThrow('이 자격증');
  });

  it('links to the official round when it is published; a date change stores a notice', async () => {
    const { goal } = await createGoal(db, uid, { certSlug: 'sqld', predictedKey: predictedKey(sqldId, 2027, 1, 'single') }, TODAY);
    await official2027('2027-01-30');
    expect(await linkPredictedGoals(db)).toBe(1);
    const [view] = await listGoals(db, uid, TODAY);
    expect(view.id).toBe(goal.id);
    expect(view.sessionId).not.toBeNull();
    expect(view.predicted).toBeNull();
    expect(view.targetDate).toBe('2027-01-30');
    expect(view.dateChangeNotice).toMatchObject({ from: '2027-01-23', to: '2027-01-30' });
    expect(view.dateChangeNotice!.sessionId).toBe(view.sessionId);
  });

  it('links without a notice when the official date equals the predicted one', async () => {
    await createGoal(db, uid, { certSlug: 'sqld', predictedKey: predictedKey(sqldId, 2027, 1, 'single') }, TODAY);
    await official2027('2027-01-23');
    await linkPredictedGoals(db);
    const [view] = await listGoals(db, uid, TODAY);
    expect(view.sessionId).not.toBeNull();
    expect(view.dateChangeNotice).toBeNull();
  });

  it('is idempotent: a second run links nothing and keeps the notice', async () => {
    await createGoal(db, uid, { certSlug: 'sqld', predictedKey: predictedKey(sqldId, 2027, 1, 'single') }, TODAY);
    await official2027('2027-01-30');
    expect(await linkPredictedGoals(db)).toBe(1);
    expect(await linkPredictedGoals(db)).toBe(0);
    const [view] = await listGoals(db, uid, TODAY);
    expect(view.dateChangeNotice?.to).toBe('2027-01-30');
  });

  it('the user list links only that user’s goals; another user’s waiting goal stays as it is', async () => {
    await createGoal(db, uid, { certSlug: 'sqld', predictedKey: predictedKey(sqldId, 2027, 1, 'single') }, TODAY);
    await createGoal(db, other, { certSlug: 'sqld', predictedKey: predictedKey(sqldId, 2027, 1, 'single') }, TODAY);
    await official2027('2027-01-30');
    const mine = await linkPredictedGoals(db, { userId: uid });
    expect(mine).toBe(1);
    const raw = async (userId: string) =>
      (await db.execute({ sql: 'SELECT session_id, pred_year FROM user_goals WHERE user_id = ?', args: [userId] })).rows[0];
    expect(await raw(other)).toMatchObject({ session_id: null, pred_year: 2027 });
    // A global run (sync or admin save) links the rest the same way.
    expect(await linkPredictedGoals(db)).toBe(1);
    expect(await raw(other)).toMatchObject({ pred_year: null });
    expect((await listGoals(db, other, TODAY))[0].targetDate).toBe('2027-01-30');
  });

  it('listing goals links on its own (lazy), without any explicit call', async () => {
    await createGoal(db, uid, { certSlug: 'sqld', predictedKey: predictedKey(sqldId, 2027, 1, 'single') }, TODAY);
    await official2027('2027-01-30');
    const [view] = await listGoals(db, uid, TODAY);
    expect(view.sessionId).not.toBeNull();
  });

  it('dismissing the notice clears it for the owner only', async () => {
    await createGoal(db, uid, { certSlug: 'sqld', predictedKey: predictedKey(sqldId, 2027, 1, 'single') }, TODAY);
    await official2027('2027-01-30');
    await linkPredictedGoals(db);
    const [view] = await listGoals(db, uid, TODAY);
    expect(await dismissGoalDateNotice(db, other, view.id)).toBeNull();
    expect((await dismissGoalDateNotice(db, uid, view.id))?.dateChangeNotice).toBeNull();
    expect((await listGoals(db, uid, TODAY))[0].dateChangeNotice).toBeNull();
  });

  it('the personal feed marks a predicted goal with [예상] and a note', async () => {
    await createGoal(db, uid, { certSlug: 'sqld', predictedKey: predictedKey(sqldId, 2027, 1, 'single') }, TODAY);
    const events = await listCalendarFeedEvents(db, uid, TODAY);
    const goal = events.find((e) => e.uid.startsWith('goal-'))!;
    expect(goal.summary).toBe('[예상] SQLD (SQL 개발자) 목표 시험');
    expect(goal.description).toBe('작년 일정을 기준으로 한 예상입니다. 공식 공고를 확인하세요.');
    const ics = buildIcsCalendar({ name: 'test', events });
    expect(ics).toContain('SUMMARY:[예상] SQLD');
  });

  it('predicted session events carry the prefix and a key-based uid', () => {
    const ev = sessionEvents({
      id: -1, key: 'pred:3:2027:1:single', predicted: true, examStart: '2027-01-23', regStart: null, regEnd: null,
      resultDate: null, sourceUrl: SOURCE, year: 2027, round: 1, stage: 'single', cert: { name: '정보처리기사' },
    });
    expect(ev).toHaveLength(1);
    expect(ev[0].uid).toBe('session-pred-3-2027-1-single-exam');
    expect(ev[0].summary).toBe('[예상] 정보처리기사 2027년 1회 시험');
    expect(goalEvent({ id: 4, targetDate: '2027-01-23', cert: { name: 'X' } }).summary).toBe('X 목표 시험');
  });
});
