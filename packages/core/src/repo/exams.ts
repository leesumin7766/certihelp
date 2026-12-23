import { type Db, withTx } from '../db';
import { type Exam, ExamInput, ExamPatch } from '../schema';
import { all, examExists, get, nowIso, parseOrThrow } from './util';

interface ExamRow {
  id: number;
  name: string;
  description: string | null;
  subjects: string;
  time_limit_min: number;
  pass_score: number;
  cert_id: number | null;
  created_at: string;
}

function toExam(r: ExamRow): Exam {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    subjects: JSON.parse(r.subjects) as string[],
    timeLimitMin: r.time_limit_min,
    passScore: r.pass_score,
    certId: r.cert_id,
    createdAt: r.created_at,
  };
}

/** Creates an exam owned by userId. */
export async function createExam(db: Db, userId: string, input: ExamInput): Promise<Exam> {
  const v = parseOrThrow(ExamInput, input);
  const res = await db.execute({
    sql: 'INSERT INTO exams (name, description, subjects, time_limit_min, pass_score, created_at, user_id) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *',
    args: [v.name, v.description || null, JSON.stringify(v.subjects), v.timeLimitMin, v.passScore, nowIso(), userId],
  });
  return toExam(res.rows[0] as unknown as ExamRow);
}

/** The exam, or null when it does not exist or belongs to another user. */
export async function getExam(db: Db, userId: string, id: number): Promise<Exam | null> {
  const r = await get<ExamRow>(db, 'SELECT * FROM exams WHERE id = ? AND user_id = ?', id, userId);
  return r ? toExam(r) : null;
}

/** Exams owned by userId. */
export async function listExams(db: Db, userId: string): Promise<Exam[]> {
  return (await all<ExamRow>(db, 'SELECT * FROM exams WHERE user_id = ? ORDER BY id', userId)).map(toExam);
}

/**
 * Updates the given fields of an exam the user owns. Omitted fields keep their value. Returns null when the exam does
 * not exist or belongs to another user; throws a Korean message when the patch is invalid.
 */
export async function updateExam(db: Db, userId: string, examId: number, patch: unknown): Promise<Exam | null> {
  const current = await getExam(db, userId, examId);
  if (!current) return null;
  const p = parseOrThrow(ExamPatch, patch);
  const merged = parseOrThrow(ExamInput, {
    name: p.name ?? current.name,
    description: p.description ?? current.description ?? '',
    subjects: p.subjects ?? current.subjects,
    timeLimitMin: p.timeLimitMin ?? current.timeLimitMin,
    passScore: p.passScore ?? current.passScore,
  });
  const res = await db.execute({
    sql: 'UPDATE exams SET name = ?, description = ?, subjects = ?, time_limit_min = ?, pass_score = ? WHERE id = ? AND user_id = ? RETURNING *',
    args: [
      merged.name,
      merged.description || null,
      JSON.stringify(merged.subjects),
      merged.timeLimitMin,
      merged.passScore,
      examId,
      userId,
    ],
  });
  return res.rows[0] ? toExam(res.rows[0] as unknown as ExamRow) : null;
}

/**
 * Deletes an exam the user owns and everything under it: materials, chunks, FTS index rows, questions, attempts (with
 * their questions and answers) and summaries. Explicit child-first deletes in one transaction (see deleteUserData).
 * Returns false when the exam does not exist or belongs to another user.
 */
export async function deleteExam(db: Db, userId: string, examId: number): Promise<boolean> {
  if (!(await examExists(db, userId, examId))) return false;
  return withTx(db, async (t) => {
    const ownedAttempts = 'SELECT id FROM attempts WHERE exam_id = ?';
    const steps: [sql: string, args: (number | string)[]][] = [
      ['DELETE FROM materials_fts WHERE exam_id = ?', [examId]],
      ['DELETE FROM material_chunks WHERE exam_id = ?', [examId]],
      ['DELETE FROM materials WHERE exam_id = ?', [examId]],
      [`DELETE FROM attempt_answers WHERE attempt_id IN (${ownedAttempts})`, [examId]],
      [`DELETE FROM attempt_questions WHERE attempt_id IN (${ownedAttempts})`, [examId]],
      ['DELETE FROM attempts WHERE exam_id = ?', [examId]],
      ['DELETE FROM questions WHERE exam_id = ?', [examId]],
      ['DELETE FROM summaries WHERE exam_id = ?', [examId]],
      ['DELETE FROM exams WHERE id = ? AND user_id = ?', [examId, userId]],
    ];
    for (const [sql, args] of steps) await t.execute({ sql, args });
    return true;
  });
}
