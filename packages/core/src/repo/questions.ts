import { type Conn, type Db, withTx } from '../db';
import {
  type CreatedBy,
  type Question,
  type QuestionInput,
  type QuestionSource,
  type QuestionStatus,
  validateQuestion,
} from '../schema';
import { all, assertExam, batch, checkedAll, get, nowIso, PermissionError } from './util';

export interface QuestionRow {
  id: number;
  exam_id: number | null;
  subject: string;
  type: string;
  question: string;
  choices: string;
  answer: string;
  explanation: string;
  difficulty: string;
  source_ref: string | null;
  created_by: string;
  created_at: string;
  cert_id?: number | null;
  scope?: string;
  status?: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  seed_key?: string | null;
}

export function toQuestion(r: QuestionRow): Question {
  return {
    id: r.id,
    examId: r.exam_id,
    source: (r.scope ?? 'personal') as QuestionSource,
    certId: r.cert_id ?? null,
    status: (r.status ?? 'published') as QuestionStatus,
    reviewedBy: r.reviewed_by ?? null,
    reviewedAt: r.reviewed_at ?? null,
    subject: r.subject,
    type: r.type as Question['type'],
    question: r.question,
    choices: JSON.parse(r.choices) as string[],
    answer: JSON.parse(r.answer) as number | string,
    explanation: r.explanation,
    difficulty: r.difficulty as Question['difficulty'],
    sourceRef: r.source_ref,
    createdBy: r.created_by as CreatedBy,
    createdAt: r.created_at,
  };
}

/**
 * SQL condition for "questions available in a study space": its personal questions, plus shared questions of the
 * certification the space is linked to, when they are published. `examExpr` is a SQL expression giving the exam id
 * (use '?' and pass the id twice, see availableArgs, or a column such as 'a.exam_id' with no parameters).
 * Every read of study-space questions goes through this one condition.
 */
export function availableCond(examExpr: string, alias = 'q'): string {
  return `((${alias}.scope = 'personal' AND ${alias}.exam_id = ${examExpr})
     OR (${alias}.scope = 'shared' AND ${alias}.status = 'published' AND ${alias}.cert_id IS NOT NULL
         AND ${alias}.cert_id = (SELECT e0.cert_id FROM exams e0 WHERE e0.id = ${examExpr})))`;
}

/** Parameters for availableCond('?'): the exam id, twice. */
export function availableArgs(examId: number): [number, number] {
  return [examId, examId];
}

/**
 * SQL condition for "questions this user may read": personal questions of their study spaces, and published shared
 * questions of a certification linked to one of their study spaces. Two parameters: the user id, twice.
 */
export function visibleToUserCond(alias = 'q'): string {
  return `((${alias}.scope = 'personal' AND ${alias}.exam_id IN (SELECT x.id FROM exams x WHERE x.user_id = ?))
     OR (${alias}.scope = 'shared' AND ${alias}.status = 'published' AND ${alias}.cert_id IN
         (SELECT y.cert_id FROM exams y WHERE y.user_id = ? AND y.cert_id IS NOT NULL)))`;
}

/**
 * Validates every item, then inserts the valid ones in one transaction (batch).
 * Validation is pure, so no statement can fail halfway and leave a partial import.
 */
export async function saveQuestions(
  db: Db,
  userId: string,
  examId: number,
  raws: unknown[],
  createdBy: CreatedBy,
): Promise<{ saved: Question[]; rejected: { index: number; error: string }[] }> {
  await assertExam(db, userId, examId);
  const rejected: { index: number; error: string }[] = [];
  const valid: QuestionInput[] = [];
  raws.forEach((raw, index) => {
    const v = validateQuestion(raw);
    if (v.ok) valid.push(v.value);
    else rejected.push({ index, error: v.error });
  });
  if (valid.length === 0) return { saved: [], rejected };

  const createdAt = nowIso();
  const results = await batch(
    db,
    valid.map((q) => ({
      sql: `INSERT INTO questions
              (exam_id, subject, type, question, choices, answer, explanation, difficulty, source_ref, created_by, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            RETURNING *`,
      args: [
        examId,
        q.subject,
        q.type,
        q.question,
        JSON.stringify(q.choices),
        JSON.stringify(q.answer),
        q.explanation,
        q.difficulty,
        q.sourceRef ?? null,
        createdBy,
        createdAt,
      ],
    })),
  );
  const saved = results.map((r) => toQuestion(r.rows[0] as unknown as QuestionRow));
  return { saved, rejected };
}

/** Questions available in the study space (personal and published shared), optionally one subject. */
export async function listQuestions(
  db: Db,
  userId: string,
  examId: number,
  opts: { subject?: string; limit?: number; random?: boolean } = {},
): Promise<Question[]> {
  const limit = opts.limit ?? 100;
  const order = opts.random ? 'RANDOM()' : 'q.id';
  const subjectSql = opts.subject ? 'AND q.subject = ?' : '';
  const rows = await checkedAll<QuestionRow>(
    db,
    userId,
    examId,
    `SELECT q.* FROM questions q
      WHERE ${availableCond('?')} ${subjectSql}
      ORDER BY ${order} LIMIT ?`,
    ...availableArgs(examId),
    ...(opts.subject ? [opts.subject] : []),
    limit,
  );
  return rows.map(toQuestion);
}

/**
 * The question, or null when the user may not read it: a personal question of another user's study space, a shared
 * question that is not published, or one of a certification the user has no study space for.
 */
export async function getQuestion(db: Conn, userId: string, id: number): Promise<Question | null> {
  const r = await get<QuestionRow>(
    db,
    `SELECT q.* FROM questions q WHERE q.id = ? AND ${visibleToUserCond('q')}`,
    id,
    userId,
    userId,
  );
  return r ? toQuestion(r) : null;
}

/** A question by id with no status or ownership check (history: the questions of a recorded attempt). */
export async function getQuestionRow(db: Conn, id: number): Promise<Question | null> {
  const r = await get<QuestionRow>(db, 'SELECT * FROM questions WHERE id = ?', id);
  return r ? toQuestion(r) : null;
}

/**
 * Question counts per subject of the study space: total available, and the split between shared and personal.
 * `count` = shared + personal.
 */
export async function countBySubject(
  db: Db,
  userId: string,
  examId: number,
): Promise<{ subject: string; count: number; shared: number; personal: number }[]> {
  const rows = await checkedAll<{ subject: string; shared: number; personal: number }>(
    db,
    userId,
    examId,
    `SELECT q.subject AS subject,
            SUM(CASE WHEN q.scope = 'shared' THEN 1 ELSE 0 END) AS shared,
            SUM(CASE WHEN q.scope = 'personal' THEN 1 ELSE 0 END) AS personal
       FROM questions q
      WHERE ${availableCond('?')}
      GROUP BY q.subject
      ORDER BY q.subject`,
    ...availableArgs(examId),
  );
  return rows.map((r) => {
    const shared = Number(r.shared);
    const personal = Number(r.personal);
    return { subject: r.subject, count: shared + personal, shared, personal };
  });
}

/**
 * The number of available questions (countBySubject's total) of every study space of the user, in one query. Spaces
 * with no questions are 0. Used by the study-space list, instead of one countBySubject per space.
 */
export async function questionCountsByExam(db: Db, userId: string): Promise<Map<number, number>> {
  const rows = await all<{ exam_id: number; n: number }>(
    db,
    `SELECT e.id AS exam_id, (SELECT COUNT(*) FROM questions q WHERE ${availableCond('e.id')}) AS n
       FROM exams e WHERE e.user_id = ?`,
    userId,
  );
  return new Map(rows.map((r) => [Number(r.exam_id), Number(r.n)]));
}

/**
 * Questions by id, with no status or ownership check (the caller has already decided which ids may be read). Ids
 * that do not exist are missing from the map.
 */
export async function getQuestionRows(db: Conn, ids: number[]): Promise<Map<number, Question>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await all<QuestionRow>(db, `SELECT * FROM questions WHERE id IN (${unique.map(() => '?').join(', ')})`, ...unique);
  return new Map(rows.map((r) => [Number(r.id), toQuestion(r)]));
}

/**
 * Questions by id that the user may read (the rule of getQuestion), in one query. Ids the user may not read are missing
 * from the map.
 */
export async function getVisibleQuestions(db: Conn, userId: string, ids: number[]): Promise<Map<number, Question>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await all<QuestionRow>(
    db,
    `SELECT q.* FROM questions q WHERE q.id IN (${unique.map(() => '?').join(', ')}) AND ${visibleToUserCond('q')}`,
    ...unique,
    userId,
    userId,
  );
  return new Map(rows.map((r) => [Number(r.id), toQuestion(r)]));
}

/** Totals of the study space's bank: shared, personal and all available questions. */
export async function bankTotals(db: Db, userId: string, examId: number): Promise<{ shared: number; personal: number; total: number }> {
  const rows = await countBySubject(db, userId, examId);
  const shared = rows.reduce((sum, r) => sum + r.shared, 0);
  const personal = rows.reduce((sum, r) => sum + r.personal, 0);
  return { shared, personal, total: shared + personal };
}

/**
 * Replaces the content of a personal question the user owns (same rules as import: the whole question is validated, so
 * `raw` is the complete question, not a patch). Returns null when the question does not exist or belongs to another
 * user. Throws PermissionError for a shared question (only the admin bank edits those), and a plain Error with the
 * Korean rejection reason when the question is invalid. Attempt history is not rewritten.
 */
export async function updateQuestion(db: Db, userId: string, questionId: number, raw: unknown): Promise<Question | null> {
  const current = await getQuestion(db, userId, questionId);
  if (!current) return null;
  if (current.source === 'shared') throw new PermissionError('공용 문제는 관리자만 수정할 수 있습니다.');
  const v = validateQuestion(raw);
  if (!v.ok) throw new Error(v.error);
  const q = v.value;
  const res = await db.execute({
    sql: `UPDATE questions
             SET subject = ?, type = ?, question = ?, choices = ?, answer = ?, explanation = ?, difficulty = ?, source_ref = ?
           WHERE id = ? AND scope = 'personal'
           RETURNING *`,
    args: [
      q.subject,
      q.type,
      q.question,
      JSON.stringify(q.choices),
      JSON.stringify(q.answer),
      q.explanation,
      q.difficulty,
      q.sourceRef ?? null,
      questionId,
    ],
  });
  return res.rows[0] ? toQuestion(res.rows[0] as unknown as QuestionRow) : null;
}

/**
 * Deletes a personal question the user owns, with its rows in attempt_questions and attempt_answers. The attempts
 * themselves stay (their stored score and total are history). Returns false when the question does not exist or belongs
 * to another user. Throws PermissionError for a shared question.
 */
export async function deleteQuestion(db: Db, userId: string, questionId: number): Promise<boolean> {
  const current = await getQuestion(db, userId, questionId);
  if (!current) return false;
  if (current.source === 'shared') throw new PermissionError('공용 문제는 관리자만 삭제할 수 있습니다.');
  await withTx(db, async (t) => {
    await t.execute({ sql: 'DELETE FROM attempt_answers WHERE question_id = ?', args: [questionId] });
    await t.execute({ sql: 'DELETE FROM attempt_questions WHERE question_id = ?', args: [questionId] });
    await t.execute({ sql: "DELETE FROM questions WHERE id = ? AND scope = 'personal'", args: [questionId] });
  });
  return true;
}
