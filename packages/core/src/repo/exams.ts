import type { Db } from '../db';
import { type Exam, ExamInput } from '../schema';
import { get, all, nowIso, parseOrThrow } from './util';

interface ExamRow {
  id: number;
  name: string;
  description: string | null;
  subjects: string;
  time_limit_min: number;
  pass_score: number;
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
