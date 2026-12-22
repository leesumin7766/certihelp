import type { Transaction } from '@libsql/client';
import { type Db, withTx } from '../db';
import { daysBetween } from '../date';
import { goalTarget, studyProgress, type StudyProgress } from '../progress';
import {
  type Certification,
  type DateChangeNotice,
  type ExamSession,
  type Goal,
  GOAL_STATUSES,
  type GoalStatus,
  GoalInput,
  type SessionStage,
} from '../schema';
import { all, get, nowIso, parseOrThrow } from './util';
import { availableCond } from './questions';
import { getCertificationBySlug } from './certifications';
import { getExamSession } from './sessions';
import { findPredictedSession, parsePredictedKey } from '../predict';

interface GoalRow {
  id: number;
  user_id: string;
  cert_id: number;
  session_id: number | null;
  target_date: string;
  status: string;
  exam_id: number | null;
  created_at: string;
  pred_year: number | null;
  pred_round: number | null;
  pred_stage: string | null;
  date_change_notice: string | null;
}

/** Stored JSON. Anything unreadable reads as no notice (the goal still shows its date). */
function parseNotice(raw: string | null): DateChangeNotice | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<DateChangeNotice>;
    return typeof v.from === 'string' && typeof v.to === 'string' && typeof v.sessionId === 'number' && typeof v.at === 'string'
      ? { from: v.from, to: v.to, sessionId: v.sessionId, at: v.at }
      : null;
  } catch {
    return null;
  }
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
    predYear: r.pred_year,
    predRound: r.pred_round,
    predStage: (r.pred_stage as SessionStage | null) ?? null,
    dateChangeNotice: parseNotice(r.date_change_notice),
  };
}

/** A goal as the dashboard shows it: certification, session, linked study space and the days left. */
export interface GoalView extends Goal {
  cert: { slug: string; name: string };
  session: { year: number; round: number; stage: ExamSession['stage']; examStart: string } | null;
  /** The predicted round this goal waits for (session is null then), or null for a goal on an official round. */
  predicted: { year: number; round: number; stage: SessionStage } | null;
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
 * Creates a 목표 시험 for the user. With a session, the target date is the session's exam date. With a predicted round
 * (predictedKey), the goal waits for the official round: its target is the predicted exam date and it is linked later
 * (linkPredictedGoals). Otherwise the caller gives a custom target date. When createStudySpace is true (the default), a
 * study space (exams row) linked to the certification is created in the same transaction, with its subjects, time limit
 * and pass score prefilled from the certification (average pass score; 60 when unknown).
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
    if (!session || session.certId !== cert.id || session.isDraft) {
      throw new Error('선택한 회차가 이 자격증의 회차가 아닙니다');
    }
  }

  // A predicted round. If the official round was published meanwhile, the goal is made on that round instead.
  let predicted: { year: number; round: number; stage: SessionStage; examStart: string } | null = null;
  if (session === null && v.predictedKey !== null) {
    const parts = parsePredictedKey(v.predictedKey);
    if (!parts || parts.certId !== cert.id) throw new Error('선택한 예상 회차가 이 자격증의 회차가 아닙니다');
    const official = await get<{ id: number }>(
      db,
      'SELECT id FROM exam_sessions WHERE cert_id = ? AND year = ? AND round = ? AND stage = ? AND is_draft = 0',
      cert.id,
      parts.year,
      parts.round,
      parts.stage,
    );
    if (official) {
      session = await getExamSession(db, official.id);
    } else {
      const p = await findPredictedSession(db, today, v.predictedKey);
      if (!p) throw new Error('선택한 예상 회차를 찾을 수 없습니다. 목록을 새로 고쳐 주세요.');
      predicted = { year: parts.year, round: parts.round, stage: parts.stage, examStart: p.examStart };
    }
  }

  const targetDate = session ? session.examStart : predicted ? predicted.examStart : v.targetDate!;
  if (targetDate < today) throw new Error('목표 날짜는 오늘 이후여야 합니다');

  return withTx(db, async (t) => {
    let examId: number | null = null;
    if (v.createStudySpace) {
      examId = await insertStudySpace(t, userId, cert, today);
    }
    const res = await t.execute({
      sql: `INSERT INTO user_goals (user_id, cert_id, session_id, target_date, status, exam_id, created_at,
                                    pred_year, pred_round, pred_stage)
            VALUES (?, ?, ?, ?, 'planned', ?, ?, ?, ?, ?) RETURNING *`,
      args: [
        userId,
        cert.id,
        session?.id ?? null,
        targetDate,
        examId,
        nowIso(),
        predicted?.year ?? null,
        predicted?.round ?? null,
        predicted?.stage ?? null,
      ],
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

/**
 * Links goals that wait for a predicted round to the official round once it exists (a non-draft session with the same
 * certification, year, round and stage). The goal takes the official session and its exam date; when the date changed,
 * a date_change_notice is stored for the user to see once. Goals without a matching official round are left alone, and a
 * linked goal is never touched again, so running this twice changes nothing. Returns the number of goals linked.
 *
 * `userId` limits the work to one user's goals (the lazy call when goals are listed). Without it, every waiting goal is
 * considered (the sync and the admin save).
 */
export async function linkPredictedGoals(db: Db, opts: { userId?: string } = {}): Promise<number> {
  const waiting = await all<{ id: number; cert_id: number; target_date: string; pred_year: number; pred_round: number; pred_stage: string }>(
    db,
    `SELECT id, cert_id, target_date, pred_year, pred_round, pred_stage FROM user_goals
      WHERE pred_year IS NOT NULL AND session_id IS NULL ${opts.userId ? 'AND user_id = ?' : ''}`,
    ...(opts.userId ? [opts.userId] : []),
  );
  if (waiting.length === 0) return 0;
  return withTx(db, async (t) => {
    let linked = 0;
    for (const g of waiting) {
      const s = await get<{ id: number; exam_start: string }>(
        t,
        'SELECT id, exam_start FROM exam_sessions WHERE cert_id = ? AND year = ? AND round = ? AND stage = ? AND is_draft = 0',
        g.cert_id,
        g.pred_year,
        g.pred_round,
        g.pred_stage,
      );
      if (!s) continue;
      const changed = s.exam_start !== g.target_date;
      const notice: DateChangeNotice | null = changed
        ? { from: g.target_date, to: s.exam_start, sessionId: s.id, at: nowIso() }
        : null;
      const res = await t.execute({
        sql: `UPDATE user_goals
                 SET session_id = ?, target_date = ?, pred_year = NULL, pred_round = NULL, pred_stage = NULL,
                     date_change_notice = COALESCE(?, date_change_notice)
               WHERE id = ? AND session_id IS NULL AND pred_year IS NOT NULL`,
        args: [s.id, s.exam_start, notice ? JSON.stringify(notice) : null, g.id],
      });
      linked += Number(res.rowsAffected);
    }
    return linked;
  });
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

/**
 * The user's goals, nearest target date first. Owner-scoped. Waiting goals that the official schedule has caught up with
 * are linked first (linkPredictedGoals), so the list is never a step behind.
 */
export async function listGoals(db: Db, userId: string, today: string): Promise<GoalView[]> {
  await linkPredictedGoals(db, { userId });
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
    predicted:
      r.pred_year === null || r.pred_round === null || r.pred_stage === null
        ? null
        : { year: r.pred_year, round: r.pred_round, stage: r.pred_stage as SessionStage },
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

/** Clears the date-change notice of the user's goal (the banner's 확인 button). Null when the goal is not found. */
export async function dismissGoalDateNotice(db: Db, userId: string, goalId: number): Promise<Goal | null> {
  const res = await db.execute({
    sql: 'UPDATE user_goals SET date_change_notice = NULL WHERE id = ? AND user_id = ? RETURNING *',
    args: [goalId, userId],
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
