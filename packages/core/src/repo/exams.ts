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

export async function createExam(db: Db, input: ExamInput): Promise<Exam> {
  const v = parseOrThrow(ExamInput, input);
  const res = await db.execute({
    sql: 'INSERT INTO exams (name, description, subjects, time_limit_min, pass_score, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *',
    args: [v.name, v.description || null, JSON.stringify(v.subjects), v.timeLimitMin, v.passScore, nowIso()],
  });
  return toExam(res.rows[0] as unknown as ExamRow);
}

export async function getExam(db: Db, id: number): Promise<Exam | null> {
  const r = await get<ExamRow>(db, 'SELECT * FROM exams WHERE id = ?', id);
  return r ? toExam(r) : null;
}

export async function listExams(db: Db): Promise<Exam[]> {
  return (await all<ExamRow>(db, 'SELECT * FROM exams ORDER BY id')).map(toExam);
}
