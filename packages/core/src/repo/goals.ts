import type { Transaction } from '@libsql/client';
import { type Db, withTx } from '../db';
import { daysBetween } from '../date';
import { goalTarget, studyProgress, type StudyProgress } from '../progress';
import { type Certification, type ExamSession, type Goal, GOAL_STATUSES, type GoalStatus, GoalInput } from '../schema';
import { all, nowIso, parseOrThrow } from './util';
import { availableCond } from './questions';
import { getCertificationBySlug } from './certifications';
import { getExamSession } from './sessions';

interface GoalRow {
  id: number;
  user_id: string;
  cert_id: number;
  session_id: number | null;
  target_date: string;
  status: string;
  exam_id: number | null;
  created_at: string;
}

function toGoal(r: GoalRow): Goal {
  return {
    id: r.id,
    userId: r.user_id,
    certId: r.cert_id,
    sessionId: r.session_id,
    targetDate: r.target_date,
    status: r.status as GoalStatus,
    examId: r.exam_id,
    createdAt: r.created_at,
  };
}

/** A goal as the dashboard shows it: certification, session, linked study space and the days left. */
export interface GoalView extends Goal {
  cert: { slug: string; name: string };
  session: { year: number; round: number; stage: ExamSession['stage']; examStart: string } | null;
  /** Days from `today` to targetDate (negative once the date has passed). */
  daysLeft: number;
  exam: { name: string; questionCount: number } | null;
  /** Distinct questions of the linked study space answered at least once (0 without a study space). */
  answeredCount: number;
  /**
   * Coverage against the goal's target (3 × the certification's question count, 100 when unknown). Without a study
   * space the bank is empty and the progress is 0 of the target.
   */
  progress: StudyProgress;
}

/**
 * Creates a 목표 시험 for the user. With a session, the target date is the session's exam date. Otherwise the caller
 * gives a custom target date. When createStudySpace is true (the default), a study space (exams row) linked to the
 * certification is created in the same transaction, with its subjects, time limit and pass score prefilled from the
 * certification (average pass score; 60 when unknown).
 */
export async function createGoal(
  db: Db,
  userId: string,
  input: unknown,
  today: string,
): Promise<{ goal: Goal; examId: number | null }> {
  const v = parseOrThrow(GoalInput, input);
  const cert = await getCertificationBySlug(db, v.certSlug);
  if (!cert) throw new Error('자격증을 찾을 수 없습니다');

  let session: ExamSession | null = null;
  if (v.sessionId !== null) {
    session = await getExamSession(db, v.sessionId);
    if (!session || session.certId !== cert.id) throw new Error('선택한 회차가 이 자격증의 회차가 아닙니다');
  }
  const targetDate = session ? session.examStart : v.targetDate!;
  if (targetDate < today) throw new Error('목표 날짜는 오늘 이후여야 합니다');

  return withTx(db, async (t) => {
    let examId: number | null = null;
    if (v.createStudySpace) {
      examId = await insertStudySpace(t, userId, cert, today);
    }
    const res = await t.execute({
      sql: `INSERT INTO user_goals (user_id, cert_id, session_id, target_date, status, exam_id, created_at)
            VALUES (?, ?, ?, ?, 'planned', ?, ?) RETURNING *`,
      args: [userId, cert.id, session?.id ?? null, targetDate, examId, nowIso()],
    });
    return { goal: toGoal(res.rows[0] as unknown as GoalRow), examId };
  });
}

/** Inserts the study space of a certification (exams row). Returns its id. */
async function insertStudySpace(
  t: Transaction,
  userId: string,
  cert: Certification,
  now: string,
): Promise<number> {
  const passScore = cert.passRule ? Math.round(cert.passRule.average) : 60;
  const res = await t.execute({
    sql: `INSERT INTO exams (name, description, subjects, time_limit_min, pass_score, created_at, user_id, cert_id)
          VALUES (?, NULL, ?, ?, ?, ?, ?, ?) RETURNING id`,
    args: [
      cert.name,
      JSON.stringify(cert.subjects.map((s) => s.name)),
      cert.timeLimitMin ?? 60,
      passScore,
      now,
      userId,
      cert.id,
    ],
  });
  return Number((res.rows[0] as unknown as { id: number }).id);
}

interface GoalViewRow extends GoalRow {
  c_slug: string;
  c_name: string;
  c_cert_id: number;
  c_question_count: number | null;
  s_year: number | null;
  s_round: number | null;
  s_stage: string | null;
  s_exam_start: string | null;
  e_name: string | null;
  question_count: number | null;
  answered_count: number | null;
}

/** The user's goals, nearest target date first. Owner-scoped. */
export async function listGoals(db: Db, userId: string, today: string): Promise<GoalView[]> {
  const rows = await all<GoalViewRow>(
    db,
    `SELECT g.*, c.slug AS c_slug, c.name AS c_name, c.id AS c_cert_id, c.question_count AS c_question_count,
            s.year AS s_year, s.round AS s_round, s.stage AS s_stage, s.exam_start AS s_exam_start,
            e.name AS e_name,
            (SELECT COUNT(*) FROM questions q WHERE g.exam_id IS NOT NULL AND ${availableCond('g.exam_id')}) AS question_count,
            (SELECT COUNT(DISTINCT aa.question_id) FROM attempt_answers aa
               JOIN attempts a ON a.id = aa.attempt_id WHERE a.exam_id = g.exam_id) AS answered_count
       FROM user_goals g
       JOIN certifications c ON c.id = g.cert_id
       LEFT JOIN exam_sessions s ON s.id = g.session_id
       LEFT JOIN exams e ON e.id = g.exam_id
      WHERE g.user_id = ?
      ORDER BY g.target_date, g.id`,
    userId,
  );
  return rows.map((r) => ({
    ...toGoal(r),
    cert: { slug: r.c_slug, name: r.c_name },
    session:
      r.session_id === null || r.s_year === null
        ? null
        : { year: r.s_year, round: r.s_round!, stage: r.s_stage as ExamSession['stage'], examStart: r.s_exam_start! },
    daysLeft: daysBetween(today, r.target_date),
    exam: r.exam_id === null || r.e_name === null ? null : { name: r.e_name, questionCount: Number(r.question_count ?? 0) },
    answeredCount: Number(r.answered_count ?? 0),
    progress: studyProgress(
      Number(r.answered_count ?? 0),
      Number(r.question_count ?? 0),
      goalTarget(r.c_question_count),
    ),
  }));
}

/** Changes the status of the user's goal. Null when the goal does not exist or belongs to another user. */
export async function updateGoalStatus(db: Db, userId: string, goalId: number, status: unknown): Promise<Goal | null> {
  if (typeof status !== 'string' || !(GOAL_STATUSES as readonly string[]).includes(status)) {
    throw new Error(`status는 ${GOAL_STATUSES.join(', ')} 중 하나여야 합니다`);
  }
  const res = await db.execute({
    sql: 'UPDATE user_goals SET status = ? WHERE id = ? AND user_id = ? RETURNING *',
    args: [status, goalId, userId],
  });
  return res.rows[0] ? toGoal(res.rows[0] as unknown as GoalRow) : null;
}

/**
 * Deletes the user's goal. The linked study space is kept (it holds the user's questions and answers); only the
 * goal is removed. Returns false when the goal does not exist or belongs to another user.
 */
export async function deleteGoal(db: Db, userId: string, goalId: number): Promise<boolean> {
  const res = await db.execute({ sql: 'DELETE FROM user_goals WHERE id = ? AND user_id = ?', args: [goalId, userId] });
  return Number(res.rowsAffected) > 0;
}
