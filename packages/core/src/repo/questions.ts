import { type Conn, type Db, withTx } from '../db';
import { type CreatedBy, type Question, type QuestionInput, validateQuestion } from '../schema';
import { all, assertExam, batch, get, nowIso } from './util';

export interface QuestionRow {
  id: number;
  exam_id: number;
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
}

export function toQuestion(r: QuestionRow): Question {
  return {
    id: r.id,
    examId: r.exam_id,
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

export async function listQuestions(
  db: Db,
  userId: string,
  examId: number,
  opts: { subject?: string; limit?: number; random?: boolean } = {},
): Promise<Question[]> {
  await assertExam(db, userId, examId);
  const limit = opts.limit ?? 100;
  const order = opts.random ? 'RANDOM()' : 'id';
  const rows = opts.subject
    ? await all<QuestionRow>(
        db,
        `SELECT * FROM questions WHERE exam_id = ? AND subject = ? ORDER BY ${order} LIMIT ?`,
        examId,
        opts.subject,
        limit,
      )
    : await all<QuestionRow>(db, `SELECT * FROM questions WHERE exam_id = ? ORDER BY ${order} LIMIT ?`, examId, limit);
  return rows.map(toQuestion);
}

/** The question, or null when it does not exist or its exam belongs to another user. */
export async function getQuestion(db: Conn, userId: string, id: number): Promise<Question | null> {
  const r = await get<QuestionRow>(
    db,
    `SELECT q.* FROM questions q JOIN exams e ON e.id = q.exam_id
      WHERE q.id = ? AND e.user_id = ?`,
    id,
    userId,
  );
  return r ? toQuestion(r) : null;
}

export async function countBySubject(
  db: Db,
  userId: string,
  examId: number,
): Promise<{ subject: string; count: number }[]> {
  await assertExam(db, userId, examId);
  return all<{ subject: string; count: number }>(
    db,
    'SELECT subject, COUNT(*) AS count FROM questions WHERE exam_id = ? GROUP BY subject ORDER BY subject',
    examId,
  );
}

/**
 * Replaces the content of a question the user owns (same rules as import: the whole question is validated, so `raw`
 * is the complete question, not a patch). Returns null when the question does not exist or belongs to another user.
 * Throws the Korean rejection reason when the question is invalid. Attempt history is not rewritten.
 */
export async function updateQuestion(db: Db, userId: string, questionId: number, raw: unknown): Promise<Question | null> {
  if (!(await getQuestion(db, userId, questionId))) return null;
  const v = validateQuestion(raw);
  if (!v.ok) throw new Error(v.error);
  const q = v.value;
  const res = await db.execute({
    sql: `UPDATE questions
             SET subject = ?, type = ?, question = ?, choices = ?, answer = ?, explanation = ?, difficulty = ?, source_ref = ?
           WHERE id = ?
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
 * Deletes a question the user owns, with its rows in attempt_questions and attempt_answers. The attempts themselves
 * stay (their stored score and total are history). Returns false when the question does not exist or belongs to
 * another user.
 */
export async function deleteQuestion(db: Db, userId: string, questionId: number): Promise<boolean> {
  if (!(await getQuestion(db, userId, questionId))) return false;
  await withTx(db, async (t) => {
    await t.execute({ sql: 'DELETE FROM attempt_answers WHERE question_id = ?', args: [questionId] });
    await t.execute({ sql: 'DELETE FROM attempt_questions WHERE question_id = ?', args: [questionId] });
    await t.execute({ sql: 'DELETE FROM questions WHERE id = ?', args: [questionId] });
  });
  return true;
}
