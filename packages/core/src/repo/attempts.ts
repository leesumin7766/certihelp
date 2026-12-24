import {
  type Attempt,
  type AttemptAnswer,
  type AttemptKind,
  type AttemptMode,
  ATTEMPT_MODES,
  type Question,
  type WrongAnswer,
  type SubjectStat,
} from '../schema';
import { type Conn, type Db, withTx } from '../db';
import { judgeAttempt, percentOf, type JudgeRule, type Judgement, type SubjectResult } from '../judging';
import { all, assertExam, checkedAll, get, nowIso } from './util';
import {
  availableArgs,
  availableCond,
  getQuestion,
  getQuestionRows,
  getVisibleQuestions,
  type QuestionRow,
  toQuestion,
} from './questions';

interface AttemptRow {
  id: number;
  exam_id: number;
  mode: string;
  started_at: string;
  finished_at: string | null;
  score: number | null;
  correct: number | null;
  total: number | null;
  abandoned: number;
  passed: number | null;
  failed_subjects: string | null;
  kind: string | null;
  time_limit_min: number | null;
}

function toAttempt(r: AttemptRow): Attempt {
  return {
    id: r.id,
    examId: r.exam_id,
    mode: r.mode as AttemptMode,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    score: r.score,
    correct: r.correct,
    total: r.total,
    abandoned: r.abandoned === 1,
    passed: r.passed === null ? null : r.passed === 1,
    failedSubjects: r.failed_subjects === null ? null : (JSON.parse(r.failed_subjects) as string[]),
    kind: (r.kind ?? null) as AttemptKind | null,
    timeLimitMin: r.time_limit_min ?? null,
  };
}

function normalizeText(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** multiple_choice: Number(selected) === answer. short_answer: normalized string equality. */
export function gradeAnswer(question: Question, selected: string | number | null): boolean {
  if (selected === null) return false;
  if (question.type === 'multiple_choice') {
    if (typeof selected === 'string' && selected.trim() === '') return false;
    return Number(selected) === Number(question.answer);
  }
  return normalizeText(String(selected)) === normalizeText(String(question.answer));
}

/**
 * Starts an attempt with the given questions, in the given order (that order is the question order the user sees).
 * `kind` marks what the run was for (daily set, real-format mock); `timeLimitMin` is the time a mock plan gave it.
 */
export async function startAttempt(
  db: Db,
  userId: string,
  examId: number,
  mode: AttemptMode,
  questionIds: number[],
  opts: { kind?: AttemptKind | null; timeLimitMin?: number | null } = {},
): Promise<Attempt> {
  await assertExam(db, userId, examId);
  if (!(ATTEMPT_MODES as readonly string[]).includes(mode)) throw new Error(`invalid mode: ${mode}`);
  const ids = [...new Set(questionIds)];
  if (ids.length === 0) throw new Error('questionIds must not be empty');

  return withTx(db, async (tx) => {
    // Every question must be available in this study space (its own, or a published shared one of its certification).
    const found = await all<{ id: number }>(
      tx,
      `SELECT q.id FROM questions q WHERE ${availableCond('?')} AND q.id IN (${ids.map(() => '?').join(', ')})`,
      ...availableArgs(examId),
      ...ids,
    );
    const foundIds = new Set(found.map((r) => r.id));
    for (const id of ids) {
      if (!foundIds.has(id)) throw new Error(`question not found in exam ${examId}: ${id}`);
    }
    const res = await tx.execute({
      sql: 'INSERT INTO attempts (exam_id, mode, started_at, total, kind, time_limit_min) VALUES (?, ?, ?, ?, ?, ?) RETURNING *',
      args: [examId, mode, nowIso(), ids.length, opts.kind ?? null, opts.timeLimitMin ?? null],
    });
    const attempt = toAttempt(res.rows[0] as unknown as AttemptRow);
    await tx.batch(
      ids.map((qid, pos) => ({
        sql: 'INSERT INTO attempt_questions (attempt_id, question_id, position) VALUES (?, ?, ?)',
        args: [attempt.id, qid, pos],
      })),
    );
    return attempt;
  });
}

/** The attempt, or null when it does not exist or its exam belongs to another user. */
async function getAttemptRow(db: Conn, userId: string, id: number): Promise<Attempt | null> {
  const r = await get<AttemptRow>(
    db,
    `SELECT a.* FROM attempts a JOIN exams e ON e.id = a.exam_id
      WHERE a.id = ? AND e.user_id = ?`,
    id,
    userId,
  );
  return r ? toAttempt(r) : null;
}

/** The newest unfinished attempt of this mode for the exam (the one a user can resume), or null. */
export async function getActiveAttempt(
  db: Db,
  userId: string,
  examId: number,
  mode: AttemptMode,
): Promise<Attempt | null> {
  await assertExam(db, userId, examId);
  const r = await get<AttemptRow>(
    db,
    `SELECT * FROM attempts
      WHERE exam_id = ? AND mode = ? AND finished_at IS NULL AND abandoned = 0
      ORDER BY id DESC LIMIT 1`,
    examId,
    mode,
  );
  return r ? toAttempt(r) : null;
}

/**
 * Ends an unfinished attempt without scoring it ("새로 시작").
 * The attempt is hidden from listAttempts (dashboard). Its recorded answers are NOT removed:
 * they were real answers, so they keep counting in getSubjectStats and getWrongAnswers.
 */
export async function abandonAttempt(db: Db, userId: string, attemptId: number): Promise<Attempt> {
  const attempt = await getAttemptRow(db, userId, attemptId);
  if (!attempt) throw new Error(`attempt not found: ${attemptId}`);
  if (attempt.finishedAt) throw new Error(`attempt already finished: ${attemptId}`);
  await db.execute({
    sql: 'UPDATE attempts SET finished_at = ?, abandoned = 1 WHERE id = ? AND finished_at IS NULL',
    args: [nowIso(), attemptId],
  });
  return (await getAttemptRow(db, userId, attemptId))!;
}

export async function recordAnswer(
  db: Db,
  userId: string,
  attemptId: number,
  questionId: number,
  selected: string | number | null,
): Promise<{ isCorrect: boolean; question: Question }> {
  const attempt = await getAttemptRow(db, userId, attemptId);
  if (!attempt) throw new Error(`attempt not found: ${attemptId}`);
  const member = await get(
    db,
    'SELECT 1 AS x FROM attempt_questions WHERE attempt_id = ? AND question_id = ?',
    attemptId,
    questionId,
  );
  if (!member) throw new Error(`question ${questionId} is not part of attempt ${attemptId}`);
  const question = await getQuestion(db, userId, questionId);
  if (!question) throw new Error(`question ${questionId} is no longer available`);
  const isCorrect = gradeAnswer(question, selected);

  // One statement: the seq subquery and the upsert are atomic together.
  await db.execute({
    sql: `INSERT INTO attempt_answers (attempt_id, question_id, selected, is_correct, answered_at, seq)
          VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM attempt_answers))
          ON CONFLICT (attempt_id, question_id) DO UPDATE SET
            selected = excluded.selected,
            is_correct = excluded.is_correct,
            answered_at = excluded.answered_at,
            seq = excluded.seq`,
    args: [attemptId, questionId, JSON.stringify(selected ?? null), isCorrect ? 1 : 0, nowIso()],
  });

  return { isCorrect, question };
}

export async function finishAttempt(db: Db, userId: string, attemptId: number): Promise<Attempt> {
  const owned = await getAttemptRow(db, userId, attemptId);
  if (!owned) throw new Error(`attempt not found: ${attemptId}`);
  return withTx(db, async (tx) => {
    const total = (
      await get<{ c: number }>(tx, 'SELECT COUNT(*) AS c FROM attempt_questions WHERE attempt_id = ?', attemptId)
    )!.c;
    const correct = (
      await get<{ c: number }>(
        tx,
        'SELECT COUNT(*) AS c FROM attempt_answers WHERE attempt_id = ? AND is_correct = 1',
        attemptId,
      )
    )!.c;
    const score = percentOf(correct, total);
    // The verdict is stored now, under the rule in force at this moment: a later change to the certification's pass
    // rule does not rewrite a finished result.
    const { rule } = await effectivePassRule(tx, owned.examId);
    const judgement = judgeAttempt(await subjectResultsOf(tx, attemptId), rule);
    await tx.execute({
      sql: 'UPDATE attempts SET finished_at = ?, correct = ?, total = ?, score = ?, passed = ?, failed_subjects = ? WHERE id = ?',
      args: [nowIso(), correct, total, score, judgement.passed ? 1 : 0, JSON.stringify(judgement.failedSubjects), attemptId],
    });
    return (await getAttemptRow(tx, userId, attemptId))!;
  });
}

/**
 * The pass rule an exam is judged by: the certification's rule when the study space is linked to a certification that
 * has one (과목 평균 + 과목당 최저), otherwise the study space's own pass score (overall percentage).
 */
export async function effectivePassRule(
  db: Conn,
  examId: number,
): Promise<{ rule: JudgeRule; source: 'certification' | 'exam' }> {
  const r = await get<{ pass_score: number; pass_rule: string | null }>(
    db,
    `SELECT e.pass_score, c.pass_rule
       FROM exams e LEFT JOIN certifications c ON c.id = e.cert_id
      WHERE e.id = ?`,
    examId,
  );
  if (!r) throw new Error(`exam not found: ${examId}`);
  return resolvePassRule(r);
}

function resolvePassRule(r: { pass_score: number; pass_rule: string | null }): { rule: JudgeRule; source: 'certification' | 'exam' } {
  if (r.pass_rule) {
    const pr = JSON.parse(r.pass_rule) as { average: number; perSubjectMin: number };
    return { rule: { average: pr.average, perSubjectMin: pr.perSubjectMin }, source: 'certification' };
  }
  return { rule: { average: r.pass_score, perSubjectMin: null }, source: 'exam' };
}

/** effectivePassRule for every study space of the user, in one query (the study-space list). */
export async function passRulesByExam(
  db: Conn,
  userId: string,
): Promise<Map<number, { rule: JudgeRule; source: 'certification' | 'exam' }>> {
  const rows = await all<{ id: number; pass_score: number; pass_rule: string | null }>(
    db,
    `SELECT e.id, e.pass_score, c.pass_rule
       FROM exams e LEFT JOIN certifications c ON c.id = e.cert_id
      WHERE e.user_id = ?`,
    userId,
  );
  return new Map(rows.map((r) => [Number(r.id), resolvePassRule(r)]));
}

/**
 * Per-subject results of an attempt over all its questions, in attempt order. Unanswered questions count as wrong.
 * Subjects are the ones the attempt's questions carry, so a subject with no questions here does not appear.
 */
export async function subjectResultsOf(db: Conn, attemptId: number): Promise<SubjectResult[]> {
  const rows = await all<{ subject: string; correct: number | null; total: number }>(
    db,
    `SELECT q.subject AS subject,
            SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END) AS correct,
            COUNT(*) AS total
       FROM attempt_questions aq
       JOIN questions q ON q.id = aq.question_id
       LEFT JOIN attempt_answers aa ON aa.attempt_id = aq.attempt_id AND aa.question_id = aq.question_id
      WHERE aq.attempt_id = ?
      GROUP BY q.subject
      ORDER BY MIN(aq.position)`,
    attemptId,
  );
  return rows.map((r) => {
    const correct = Number(r.correct ?? 0);
    const total = Number(r.total);
    return { subject: r.subject, correct, total, score: percentOf(correct, total) };
  });
}

export interface AttemptResult {
  attempt: Attempt;
  /** Per-subject results (all questions of the attempt). */
  subjects: SubjectResult[];
  /** The verdict: stored when the attempt finished under v10 or later, else judged now. Null while unfinished or abandoned. */
  judgement: Judgement | null;
  /** The rule the attempt is judged by, and where it comes from. */
  rule: JudgeRule & { source: 'certification' | 'exam' };
}

/**
 * Attempts with their per-subject results, judgement and the rule used, for many attempts at once (the exam page's
 * verdicts). Owner-scoped: attempts that do not exist or belong to another user are missing from the map. Two reads in
 * total, whatever the number of attempts. getAttemptResult is the one-attempt form of this function.
 */
export async function getAttemptResults(db: Db, userId: string, attemptIds: number[]): Promise<Map<number, AttemptResult>> {
  const out = new Map<number, AttemptResult>();
  const ids = [...new Set(attemptIds)];
  if (ids.length === 0) return out;
  const marks = ids.map(() => '?').join(', ');
  const [owned, subjectRows] = await Promise.all([
    // The attempt with its exam's subject order and pass rule (the exam and certification it is judged by).
    all<AttemptRow & { exam_subjects: string | null; pass_score: number; pass_rule: string | null }>(
      db,
      `SELECT a.*, e.subjects AS exam_subjects, e.pass_score AS pass_score, c.pass_rule AS pass_rule
         FROM attempts a
         JOIN exams e ON e.id = a.exam_id
         LEFT JOIN certifications c ON c.id = e.cert_id
        WHERE e.user_id = ? AND a.id IN (${marks})`,
      userId,
      ...ids,
    ),
    // Per-subject results of every attempt, in the attempt's question order (see subjectResultsOf).
    all<{ attempt_id: number; subject: string; correct: number | null; total: number }>(
      db,
      `SELECT aq.attempt_id AS attempt_id, q.subject AS subject,
              SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END) AS correct,
              COUNT(*) AS total
         FROM attempt_questions aq
         JOIN questions q ON q.id = aq.question_id
         LEFT JOIN attempt_answers aa ON aa.attempt_id = aq.attempt_id AND aa.question_id = aq.question_id
        WHERE aq.attempt_id IN (${marks})
        GROUP BY aq.attempt_id, q.subject
        ORDER BY aq.attempt_id, MIN(aq.position)`,
      ...ids,
    ),
  ]);
  const subjectsByAttempt = new Map<number, SubjectResult[]>();
  for (const r of subjectRows) {
    const correct = Number(r.correct ?? 0);
    const total = Number(r.total);
    const list = subjectsByAttempt.get(Number(r.attempt_id)) ?? [];
    list.push({ subject: r.subject, correct, total, score: percentOf(correct, total) });
    subjectsByAttempt.set(Number(r.attempt_id), list);
  }
  for (const row of owned) {
    const attempt = toAttempt(row);
    const { rule, source } = resolvePassRule({ pass_score: row.pass_score, pass_rule: row.pass_rule });
    // List subjects in the study space's own order (the exam's subject list), then any others in question order.
    const order: string[] = JSON.parse(row.exam_subjects || '[]') as string[];
    const rank = (name: string) => {
      const i = order.indexOf(name);
      return i === -1 ? order.length : i;
    };
    const subjects = (subjectsByAttempt.get(attempt.id) ?? [])
      .map((s, i) => ({ s, i }))
      .sort((a, b) => rank(a.s.subject) - rank(b.s.subject) || a.i - b.i)
      .map(({ s }) => s);
    let judgement: Judgement | null = null;
    if (attempt.finishedAt !== null && !attempt.abandoned) {
      const judged = judgeAttempt(subjects, rule);
      judgement =
        attempt.passed !== null
          ? { passed: attempt.passed, average: judged.average, failedSubjects: attempt.failedSubjects ?? [] }
          : judged;
    }
    out.set(attempt.id, { attempt, subjects, judgement, rule: { ...rule, source } });
  }
  return out;
}

/**
 * An attempt with its per-subject results, judgement and the rule used. Owner-scoped: null when the attempt does not
 * exist or belongs to another user.
 */
export async function getAttemptResult(db: Db, userId: string, attemptId: number): Promise<AttemptResult | null> {
  return (await getAttemptResults(db, userId, [attemptId])).get(attemptId) ?? null;
}

/** The attempt with its recorded answers, or null when it does not exist or belongs to another user. */
export async function getAttempt(
  db: Db,
  userId: string,
  id: number,
): Promise<(Attempt & { answers: (AttemptAnswer & { question: Question })[] }) | null> {
  const attempt = await getAttemptRow(db, userId, id);
  if (!attempt) return null;
  const rows = await all<{ question_id: number; selected: string | null; is_correct: number; answered_at: string }>(
    db,
    `SELECT aa.question_id, aa.selected, aa.is_correct, aa.answered_at
       FROM attempt_answers aa
       JOIN attempt_questions aq ON aq.attempt_id = aa.attempt_id AND aq.question_id = aa.question_id
      WHERE aa.attempt_id = ?
      ORDER BY aq.position`,
    id,
  );
  const questions = await getQuestionRows(db, rows.map((r) => r.question_id));
  const answers = rows.map((r) => ({
    attemptId: id,
    questionId: r.question_id,
    selected: JSON.parse(r.selected ?? 'null') as string | number | null,
    isCorrect: r.is_correct === 1,
    answeredAt: r.answered_at,
    question: questions.get(Number(r.question_id))!,
  }));
  return { ...attempt, answers };
}

/** Every question assigned to the attempt, in attempt order, including unanswered ones. */
export async function getAttemptQuestions(db: Db, userId: string, attemptId: number): Promise<Question[]> {
  if (!(await getAttemptRow(db, userId, attemptId))) throw new Error(`attempt not found: ${attemptId}`);
  return (
    await all<QuestionRow>(
      db,
      `SELECT q.* FROM attempt_questions aq
         JOIN questions q ON q.id = aq.question_id
        WHERE aq.attempt_id = ?
        ORDER BY aq.position`,
      attemptId,
    )
  ).map(toQuestion);
}

/** Recent attempts for the dashboard. Abandoned attempts are hidden (see abandonAttempt). */
export async function listAttempts(db: Db, userId: string, examId: number, limit = 10): Promise<Attempt[]> {
  return (
    await checkedAll<AttemptRow>(
      db,
      userId,
      examId,
      'SELECT * FROM attempts WHERE exam_id = ? AND abandoned = 0 ORDER BY id DESC LIMIT ?',
      examId,
      limit,
    )
  ).map(toAttempt);
}

export async function getSubjectStats(db: Db, userId: string, examId: number): Promise<SubjectStat[]> {
  // The ownership check, the question counts and the answers are independent: one round-trip wave.
  const [, counts, answers] = await Promise.all([
    assertExam(db, userId, examId),
    all<{ subject: string; question_count: number }>(
      db,
      `SELECT q.subject AS subject, COUNT(*) AS question_count
         FROM questions q
        WHERE ${availableCond('?')}
        GROUP BY q.subject
        ORDER BY q.subject`,
      ...availableArgs(examId),
    ),
    // Answers come from this study space's attempts only (a shared question may also be answered in another space).
    all<{ subject: string; answered_count: number; correct_rate: number | null }>(
      db,
      `SELECT q.subject AS subject,
              COUNT(DISTINCT aa.question_id) AS answered_count,
              AVG(aa.is_correct) AS correct_rate
         FROM attempt_answers aa
         JOIN attempts a ON a.id = aa.attempt_id
         JOIN questions q ON q.id = aa.question_id
        WHERE a.exam_id = ?
        GROUP BY q.subject`,
      examId,
    ),
  ]);
  const bySubject = new Map(answers.map((a) => [a.subject, a]));
  return counts.map((c) => {
    const a = bySubject.get(c.subject);
    return {
      subject: c.subject,
      questionCount: Number(c.question_count),
      answeredCount: Number(a?.answered_count ?? 0),
      correctRate: a && a.correct_rate !== null ? Number(a.correct_rate) : null,
    };
  });
}

/**
 * The subject to practise when the user picks "취약 과목": the lowest correct rate among subjects with at least
 * MIN_WEAK_ANSWERS recorded answers in this study space. Null when no subject qualifies (the caller uses all subjects).
 */
export const MIN_WEAK_ANSWERS = 3;
export async function weakestSubject(db: Db, userId: string, examId: number): Promise<string | null> {
  return weakestSubjectOf(await getSubjectStats(db, userId, examId));
}

/** weakestSubject for stats that are already loaded (getSubjectStats), so a page does not read them twice. */
export function weakestSubjectOf(stats: SubjectStat[]): string | null {
  const weak = stats
    .filter((s) => s.correctRate !== null && s.answeredCount >= MIN_WEAK_ANSWERS)
    .map((s) => ({ subject: s.subject, rate: s.correctRate as number, answered: s.answeredCount }))
    .sort((a, b) => a.rate - b.rate || b.answered - a.answered || a.subject.localeCompare(b.subject));
  return weak[0]?.subject ?? null;
}

/**
 * Questions whose most recent recorded answer in this study space is wrong. Answers come from this study space's attempts
 * (a shared question answered elsewhere does not count here). Questions that are no longer available (hidden) are left out.
 */
export async function getWrongAnswers(db: Db, userId: string, examId: number, limit = 50): Promise<WrongAnswer[]> {
  const rows = await checkedAll<{ question_id: number; selected: string | null; answered_at: string }>(
    db,
    userId,
    examId,
    `SELECT aa.question_id, aa.selected, aa.answered_at
       FROM attempt_answers aa
       JOIN attempts a ON a.id = aa.attempt_id
       JOIN questions q ON q.id = aa.question_id
      WHERE a.exam_id = ?
        AND aa.is_correct = 0
        AND ${availableCond('a.exam_id')}
        AND aa.seq = (
          SELECT MAX(x.seq) FROM attempt_answers x JOIN attempts b ON b.id = x.attempt_id
           WHERE x.question_id = aa.question_id AND b.exam_id = a.exam_id
        )
      ORDER BY aa.seq DESC
      LIMIT ?`,
    examId,
    limit,
  );
  const questions = await getVisibleQuestions(db, userId, rows.map((r) => r.question_id));
  return rows.map((r) => ({
    question: questions.get(Number(r.question_id))!,
    lastSelected: JSON.parse(r.selected ?? 'null') as string | number | null,
    answeredAt: r.answered_at,
  }));
}
