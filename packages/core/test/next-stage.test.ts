import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  createExamSession,
  createGoal,
  getCertificationBySlug,
  listGoals,
  startPracticalGoal,
  type Db,
  updateGoalStatus,
} from '../src/index';

const TODAY = '2026-12-20';
const SOURCE = 'https://www.q-net.or.kr/x';
let db: Db;
let certId = 0;
let uid = '';

async function session(year: number, round: number, stage: 'written' | 'practical', examStart: string) {
  return createExamSession(
    db,
    certId,
    { year, round, stage, regStart: null, regEnd: null, examStart, examEnd: examStart, resultDate: null, source: 'manual', sourceUrl: SOURCE },
    TODAY,
  );
}

/** Practical rounds of last year, so the 2027 practical round can be predicted. */
async function seedLastYearPractical() {
  await session(2026, 1, 'written', '2026-01-20');
  await session(2026, 1, 'practical', '2026-03-08');
}

/** A goal on the official 2027 written round, marked as passed. */
async function passedWrittenGoal(): Promise<number> {
  const written = await session(2027, 1, 'written', '2027-01-30');
  const { goal } = await createGoal(db, uid, { certSlug: 'info-processing-engineer', sessionId: written.id, createStudySpace: true }, TODAY);
  await updateGoalStatus(db, uid, goal.id, 'passed');
  return goal.id;
}

async function studySpacesNamedPractical(): Promise<number> {
  const r = await db.execute({
    sql: "SELECT COUNT(*) AS c FROM exams WHERE user_id = ? AND name = '정보처리기사 실기'",
    args: [uid],
  });
  return Number(r.rows[0].c);
}

describe('TC-CORE-STAGE 필기 → 실기 전환 (startPracticalGoal)', () => {
  beforeEach(async () => {
    db = await createTestDb();
    certId = (await getCertificationBySlug(db, 'info-processing-engineer'))!.id;
    uid = await createTestUser(db, 'stage-owner@test.dev');
  });

  it('with the official practical round: the goal links to it and gets a 실기 study space without subjects, pass score 60', async () => {
    const goalId = await passedWrittenGoal();
    await session(2027, 1, 'practical', '2027-03-06');
    const result = await startPracticalGoal(db, uid, goalId, TODAY);
    expect(result!.status).toBe('created');
    expect(result!.goal).toMatchObject({ status: 'planned', targetDate: '2027-03-06', predYear: null });
    expect(result!.goal!.sessionId).not.toBeNull();
    const exam = await db.execute({ sql: 'SELECT name, subjects, pass_score, cert_id FROM exams WHERE id = ?', args: [result!.examId!] });
    expect(exam.rows[0]).toMatchObject({ name: '정보처리기사 실기', subjects: '[]', pass_score: 60, cert_id: certId });

    // The old goal stays passed, and the list shows the link on the written goal.
    const views = await listGoals(db, uid, TODAY);
    const written = views.find((g) => g.id === goalId)!;
    expect(written.status).toBe('passed');
    expect(written.stage).toBe('written');
    expect(written.nextStageGoalId).toBe(result!.goal!.id);
    expect(views.find((g) => g.id === result!.goal!.id)!.stage).toBe('practical');
  });

  it('is idempotent: a second call returns the existing practical goal and creates nothing', async () => {
    const goalId = await passedWrittenGoal();
    await session(2027, 1, 'practical', '2027-03-06');
    const first = await startPracticalGoal(db, uid, goalId, TODAY);
    const second = await startPracticalGoal(db, uid, goalId, TODAY);
    expect(second!.status).toBe('existing');
    expect(second!.goal!.id).toBe(first!.goal!.id);
    expect(second!.examId).toBe(first!.examId);
    expect(await studySpacesNamedPractical()).toBe(1);
    const goals = (await listGoals(db, uid, TODAY)).filter((g) => g.stage === 'practical');
    expect(goals).toHaveLength(1);
  });

  it('with only a predicted practical round: the goal waits for it (pred_* set, D-day from the predicted date)', async () => {
    await seedLastYearPractical();
    const goalId = await passedWrittenGoal();
    const result = await startPracticalGoal(db, uid, goalId, TODAY);
    expect(result!.status).toBe('created');
    expect(result!.goal).toMatchObject({ sessionId: null, predYear: 2027, predRound: 1, predStage: 'practical' });
    expect(result!.goal!.targetDate).toMatch(/^2027-/);
    const again = await startPracticalGoal(db, uid, goalId, TODAY);
    expect(again!.status).toBe('existing');
    expect(again!.goal!.id).toBe(result!.goal!.id);
    expect(await studySpacesNamedPractical()).toBe(1);
  });

  it('with no practical round known: needs a date; with a date given, the goal is made on it', async () => {
    const goalId = await passedWrittenGoal();
    const asked = await startPracticalGoal(db, uid, goalId, TODAY);
    expect(asked).toEqual({ status: 'needs-date', goal: null, examId: null });
    expect(await studySpacesNamedPractical()).toBe(0);

    const made = await startPracticalGoal(db, uid, goalId, TODAY, { targetDate: '2027-03-10' });
    expect(made!.status).toBe('created');
    // The date is the user's own until the official round is published: the goal records the round it waits for.
    expect(made!.goal).toMatchObject({ targetDate: '2027-03-10', sessionId: null, predYear: 2027, predRound: 1, predStage: 'practical' });
    expect(await studySpacesNamedPractical()).toBe(1);
    // Asking again with a date finds the same practical goal (no duplicate).
    const again = await startPracticalGoal(db, uid, goalId, TODAY, { targetDate: '2027-03-10' });
    expect(again!.status).toBe('existing');
    expect(again!.goal!.id).toBe(made!.goal!.id);
    expect(await studySpacesNamedPractical()).toBe(1);
    const views = await listGoals(db, uid, TODAY);
    expect(views.find((g) => g.id === goalId)!.nextStageGoalId).toBe(made!.goal!.id);
  });

  it('only a passed goal on the written stage can start the practical stage', async () => {
    const written = await session(2027, 1, 'written', '2027-01-30');
    const { goal } = await createGoal(db, uid, { certSlug: 'info-processing-engineer', sessionId: written.id, createStudySpace: false }, TODAY);
    await expect(startPracticalGoal(db, uid, goal.id, TODAY)).rejects.toThrow('필기 합격');
  });

  it('another user’s goal is not found', async () => {
    const goalId = await passedWrittenGoal();
    const other = await createTestUser(db, 'stage-other@test.dev');
    expect(await startPracticalGoal(db, other, goalId, TODAY)).toBeNull();
  });
});
