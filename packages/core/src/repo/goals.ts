import type { InStatement, Transaction } from '@libsql/client';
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
import { all, batch, get, nowIso, parseOrThrow } from './util';
import { availableCond } from './questions';
import { getCertificationById, getCertificationBySlug } from './certifications';
import { getExamSession } from './sessions';
import { findPredictedSession, parsePredictedKey, predictedKey } from '../predict';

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
  /** The stage of the round this goal is for (official session, else the predicted round), or null for a custom date. */
  stage: SessionStage | null;
  /**
   * For a passed written goal: the practical goal of the same certification and round, when one exists (the next-stage
   * prompt is hidden then). Null otherwise.
   */
  nextStageGoalId: number | null;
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
  // The official rounds of every certification that has a waiting goal: one read, matched in memory.
  const certIds = [...new Set(waiting.map((g) => g.cert_id))];
  const sessions = await all<{ id: number; cert_id: number; year: number; round: number; stage: string; exam_start: string }>(
    db,
    `SELECT id, cert_id, year, round, stage, exam_start FROM exam_sessions
      WHERE is_draft = 0 AND cert_id IN (${certIds.map(() => '?').join(', ')})`,
    ...certIds,
  );
  // UNIQUE (cert_id, year, round, stage) means at most one official round per key.
  const byKey = new Map(sessions.map((s) => [`${s.cert_id}|${s.year}|${s.round}|${s.stage}`, s]));
  const stmts: InStatement[] = [];
  for (const g of waiting) {
    const s = byKey.get(`${g.cert_id}|${g.pred_year}|${g.pred_round}|${g.pred_stage}`);
    if (!s) continue;
    const changed = s.exam_start !== g.target_date;
    const notice: DateChangeNotice | null = changed
      ? { from: g.target_date, to: s.exam_start, sessionId: s.id, at: nowIso() }
      : null;
    // The WHERE repeats the waiting test, so a goal linked meanwhile by another request is not touched twice.
    stmts.push({
      sql: `UPDATE user_goals
               SET session_id = ?, target_date = ?, pred_year = NULL, pred_round = NULL, pred_stage = NULL,
                   date_change_notice = COALESCE(?, date_change_notice)
             WHERE id = ? AND session_id IS NULL AND pred_year IS NOT NULL`,
      args: [s.id, s.exam_start, notice ? JSON.stringify(notice) : null, g.id],
    });
  }
  if (stmts.length === 0) return 0;
  // All updates in one write transaction (a single round trip on a remote database).
  const results = await batch(db, stmts);
  return results.reduce((linked, r) => linked + Number(r.rowsAffected), 0);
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

/** The user's goals with their certification, session, study space and answer counts (listGoals). */
async function readGoalViewRows(db: Db, userId: string): Promise<GoalViewRow[]> {
  return all<GoalViewRow>(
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
}

/**
 * The user's goals, nearest target date first. Owner-scoped. Waiting goals that the official schedule has caught up with
 * are linked first (linkPredictedGoals), so the list is never a step behind.
 */
export async function listGoals(db: Db, userId: string, today: string): Promise<GoalView[]> {
  // One read in the usual case. Only when a goal waits for an official round is it linked, and then the list is read again.
  let rows = await readGoalViewRows(db, userId);
  if (rows.some((r) => r.pred_year !== null && r.session_id === null)) {
    if ((await linkPredictedGoals(db, { userId })) > 0) rows = await readGoalViewRows(db, userId);
  }
  // Practical goals by certification and round, to find the next stage of each passed written goal.
  const roundOf = (r: GoalViewRow) => {
    const year = r.s_year ?? r.pred_year;
    const round = r.s_round ?? r.pred_round;
    return year === null || round === null ? null : `${r.cert_id}|${year}|${round}`;
  };
  const practicalByRound = new Map<string, number>();
  for (const r of rows) {
    const stage = r.s_stage ?? r.pred_stage;
    const key = roundOf(r);
    if (stage === 'practical' && key !== null && !practicalByRound.has(key)) practicalByRound.set(key, r.id);
  }
  return rows.map((r) => ({
    ...toGoal(r),
    cert: { slug: r.c_slug, name: r.c_name },
    stage: ((r.s_stage ?? r.pred_stage) as SessionStage | null) ?? null,
    nextStageGoalId: (() => {
      const key = roundOf(r);
      if (r.status !== 'passed' || (r.s_stage ?? r.pred_stage) !== 'written' || key === null) return null;
      return practicalByRound.get(key) ?? null;
    })(),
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

export interface NextStageResult {
  /** 'created': the practical goal was made now. 'existing': it already existed (nothing changed). 'needs-date': no round is known, a date is needed. */
  status: 'created' | 'existing' | 'needs-date';
  goal: Goal | null;
  examId: number | null;
}

/**
 * 필기 → 실기 전환 (docs/UX-REVIEW-2026-12.md #10). For a passed goal whose round is the written stage: the same
 * certification, year and round, stage 'practical'. The practical round is the official session when it exists, else the
 * predicted one, else the given targetDate. A new study space "<cert> 실기" (no subjects, pass score 60) is created with it.
 * Idempotent: an existing practical goal of that round is returned as it is. The original goal is not changed.
 * Null when the user's goal does not exist.
 */
export async function startPracticalGoal(
  db: Db,
  userId: string,
  goalId: number,
  today: string,
  opts: { targetDate?: string | null } = {},
): Promise<NextStageResult | null> {
  const row = await get<GoalRow>(
    db,
    'SELECT * FROM user_goals WHERE id = ? AND user_id = ?',
    goalId,
    userId,
  );
  if (!row) return null;

  // The round this goal is for: its official session, or the predicted round it waits for.
  let year: number | null = null;
  let round: number | null = null;
  let stage: string | null = null;
  if (row.session_id !== null) {
    const s = await getExamSession(db, row.session_id);
    if (s) {
      year = s.year;
      round = s.round;
      stage = s.stage;
    }
  } else if (row.pred_year !== null) {
    year = row.pred_year;
    round = row.pred_round;
    stage = row.pred_stage;
  }
  if (row.status !== 'passed' || stage !== 'written' || year === null || round === null) {
    throw new Error('필기 합격으로 처리된 목표에서만 실기 준비를 시작할 수 있어요');
  }

  // Idempotent: a practical goal of the same certification and round already exists.
  const existing = await get<GoalRow>(
    db,
    `SELECT g.* FROM user_goals g
       LEFT JOIN exam_sessions s ON s.id = g.session_id
      WHERE g.user_id = ? AND g.cert_id = ?
        AND ((s.id IS NOT NULL AND s.year = ? AND s.round = ? AND s.stage = 'practical')
          OR (g.session_id IS NULL AND g.pred_year = ? AND g.pred_round = ? AND g.pred_stage = 'practical'))
      ORDER BY g.id LIMIT 1`,
    userId,
    row.cert_id,
    year,
    round,
    year,
    round,
  );
  if (existing) {
    return { status: 'existing', goal: toGoal(existing), examId: existing.exam_id };
  }

  const cert = (await getCertificationById(db, row.cert_id))!;
  const official = await get<{ id: number; exam_start: string }>(
    db,
    "SELECT id, exam_start FROM exam_sessions WHERE cert_id = ? AND year = ? AND round = ? AND stage = 'practical' AND is_draft = 0",
    row.cert_id,
    year,
    round,
  );
  let targetDate: string | null = null;
  let sessionId: number | null = null;
  let predYear: number | null = null;
  let predRound: number | null = null;
  let predStage: SessionStage | null = null;
  if (official) {
    targetDate = official.exam_start;
    sessionId = official.id;
  } else {
    // Not published yet: the goal records the practical round it waits for (pred_*), so the same round is found again
    // (idempotency) and linkPredictedGoals attaches it to the official round when that is published.
    predYear = year;
    predRound = round;
    predStage = 'practical';
    const predicted = await findPredictedSession(db, today, predictedKey(row.cert_id, year, round, 'practical'));
    if (predicted) targetDate = predicted.examStart;
    else if (opts.targetDate) targetDate = opts.targetDate;
  }
  if (targetDate === null) return { status: 'needs-date', goal: null, examId: null };
  if (targetDate < today) throw new Error('목표 날짜는 오늘 이후여야 합니다');

  return withTx(db, async (t) => {
    const examRes = await t.execute({
      sql: `INSERT INTO exams (name, description, subjects, time_limit_min, pass_score, created_at, user_id, cert_id)
            VALUES (?, NULL, '[]', ?, 60, ?, ?, ?) RETURNING id`,
      args: [`${cert.name} 실기`, cert.timeLimitMin ?? 60, nowIso(), userId, row.cert_id],
    });
    const examId = Number((examRes.rows[0] as unknown as { id: number }).id);
    const res = await t.execute({
      sql: `INSERT INTO user_goals (user_id, cert_id, session_id, target_date, status, exam_id, created_at,
                                    pred_year, pred_round, pred_stage)
            VALUES (?, ?, ?, ?, 'planned', ?, ?, ?, ?, ?) RETURNING *`,
      args: [userId, row.cert_id, sessionId, targetDate, examId, nowIso(), predYear, predRound, predStage],
    });
    return { status: 'created' as const, goal: toGoal(res.rows[0] as unknown as GoalRow), examId };
  });
}
