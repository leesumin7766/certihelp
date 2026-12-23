import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  createExamSession,
  createGoal,
  deleteGoal,
  deleteUserData,
  getCertificationBySlug,
  getExam,
  listGoals,
  updateGoalStatus,
  type Db,
} from '../src/index';

const TODAY = '2026-12-20';
let db: Db;
let uid = '';
let other = '';
let sqldSessionId = 0;

describe('TC-CORE-23 goals and study spaces', () => {
  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'goal-owner@test.dev');
    other = await createTestUser(db, 'goal-other@test.dev');
    const sqld = (await getCertificationBySlug(db, 'sqld'))!;
    const s = await createExamSession(
      db,
      sqld.id,
      {
        year: 2027, round: 1, stage: 'single', regStart: '2026-12-10', regEnd: '2026-12-25',
        examStart: '2027-01-20', examEnd: '2027-01-20', resultDate: '2027-02-05', sourceUrl: 'https://www.dataq.or.kr/x',
      },
      TODAY,
    );
    sqldSessionId = s.id;
  });

  it('a goal on a session targets its exam date and creates a prefilled study space', async () => {
    const { goal, examId } = await createGoal(db, uid, { certSlug: 'sqld', sessionId: sqldSessionId }, TODAY);
    expect(goal).toMatchObject({ userId: uid, status: 'planned', targetDate: '2027-01-20', sessionId: sqldSessionId, examId });
    const exam = await getExam(db, uid, examId!);
    expect(exam).toMatchObject({ name: 'SQLD (SQL 개발자)', timeLimitMin: 90, passScore: 60, certId: goal.certId });
    expect(exam!.subjects).toEqual(['데이터 모델링의 이해', 'SQL 기본과 활용']);
  });

  it('a custom target date works without a session; createStudySpace false creates no study space', async () => {
    const { goal, examId } = await createGoal(
      db,
      uid,
      { certSlug: 'adsp', targetDate: '2027-03-01', createStudySpace: false },
      TODAY,
    );
    expect(goal.sessionId).toBeNull();
    expect(goal.targetDate).toBe('2027-03-01');
    expect(examId).toBeNull();
    const views = await listGoals(db, uid, TODAY);
    expect(views[0].exam).toBeNull();
    expect(views[0].daysLeft).toBe(71);
  });

  it('rejects a session of another certification, a past date, and no date at all', async () => {
    await expect(createGoal(db, uid, { certSlug: 'adsp', sessionId: sqldSessionId }, TODAY)).rejects.toThrow('회차');
    await expect(createGoal(db, uid, { certSlug: 'adsp', targetDate: '2026-12-01' }, TODAY)).rejects.toThrow('오늘 이후');
    await expect(createGoal(db, uid, { certSlug: 'adsp' }, TODAY)).rejects.toThrow('회차를 고르거나');
    await expect(createGoal(db, uid, { certSlug: 'nope', targetDate: '2027-01-01' }, TODAY)).rejects.toThrow('자격증을 찾을');
  });

  it('listGoals shows D-day, the session and the linked study space with its question count', async () => {
    await createGoal(db, uid, { certSlug: 'sqld', sessionId: sqldSessionId }, TODAY);
    const [view] = await listGoals(db, uid, TODAY);
    expect(view.daysLeft).toBe(31);
    expect(view.session).toMatchObject({ year: 2027, round: 1, examStart: '2027-01-20' });
    expect(view.exam).toEqual({ name: 'SQLD (SQL 개발자)', questionCount: 0 });
    expect(view.cert.slug).toBe('sqld');
    // the same goal seen on the exam date itself
    expect((await listGoals(db, uid, '2027-01-20'))[0].daysLeft).toBe(0);
  });

  it('status can be changed by the owner only; invalid status is refused', async () => {
    const { goal } = await createGoal(db, uid, { certSlug: 'sqld', sessionId: sqldSessionId }, TODAY);
    expect((await updateGoalStatus(db, uid, goal.id, 'applied'))?.status).toBe('applied');
    expect(await updateGoalStatus(db, other, goal.id, 'passed')).toBeNull();
    await expect(updateGoalStatus(db, uid, goal.id, 'done')).rejects.toThrow('status');
    expect((await listGoals(db, uid, TODAY))[0].status).toBe('applied');
  });

  it('delete is owner-scoped and keeps the study space', async () => {
    const { goal, examId } = await createGoal(db, uid, { certSlug: 'sqld', sessionId: sqldSessionId }, TODAY);
    expect(await deleteGoal(db, other, goal.id)).toBe(false);
    expect(await deleteGoal(db, uid, goal.id)).toBe(true);
    expect(await listGoals(db, uid, TODAY)).toEqual([]);
    expect(await getExam(db, uid, examId!)).not.toBeNull();
  });

  it('deleting the account removes its goals', async () => {
    await createGoal(db, uid, { certSlug: 'sqld', sessionId: sqldSessionId }, TODAY);
    await deleteUserData(db, uid);
    expect(await listGoals(db, uid, TODAY)).toEqual([]);
  });
});
