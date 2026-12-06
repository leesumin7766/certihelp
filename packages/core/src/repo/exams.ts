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

export function createExam(db: Db, input: ExamInput): Exam {
  const v = parseOrThrow(ExamInput, input);
  const res = db
    .prepare(
      'INSERT INTO exams (name, description, subjects, time_limit_min, pass_score, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(v.name, v.description || null, JSON.stringify(v.subjects), v.timeLimitMin, v.passScore, nowIso());
  return getExam(db, Number(res.lastInsertRowid))!;
}

export function getExam(db: Db, id: number): Exam | null {
  const r = get<ExamRow>(db, 'SELECT * FROM exams WHERE id = ?', id);
  return r ? toExam(r) : null;
}

export function listExams(db: Db): Exam[] {
  return all<ExamRow>(db, 'SELECT * FROM exams ORDER BY id').map(toExam);
}
