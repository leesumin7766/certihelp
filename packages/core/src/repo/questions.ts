import type { Db } from '../db';
import { type CreatedBy, type Question, validateQuestion } from '../schema';
import { all, assertExam, get, nowIso, tx } from './util';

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

export function saveQuestions(
  db: Db,
  examId: number,
  raws: unknown[],
  createdBy: CreatedBy,
): { saved: Question[]; rejected: { index: number; error: string }[] } {
  assertExam(db, examId);
  const saved: Question[] = [];
  const rejected: { index: number; error: string }[] = [];

  tx(db, () => {
    const ins = db.prepare(
      `INSERT INTO questions
         (exam_id, subject, type, question, choices, answer, explanation, difficulty, source_ref, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    raws.forEach((raw, index) => {
      const v = validateQuestion(raw);
      if (!v.ok) {
        rejected.push({ index, error: v.error });
        return;
      }
      const q = v.value;
      const res = ins.run(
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
        nowIso(),
      );
      saved.push(getQuestion(db, Number(res.lastInsertRowid))!);
    });
  });

  return { saved, rejected };
}

export function listQuestions(
  db: Db,
  examId: number,
  opts: { subject?: string; limit?: number; random?: boolean } = {},
): Question[] {
  const limit = opts.limit ?? 100;
  const order = opts.random ? 'RANDOM()' : 'id';
  const rows = opts.subject
    ? all<QuestionRow>(
        db,
        `SELECT * FROM questions WHERE exam_id = ? AND subject = ? ORDER BY ${order} LIMIT ?`,
        examId,
        opts.subject,
        limit,
      )
    : all<QuestionRow>(db, `SELECT * FROM questions WHERE exam_id = ? ORDER BY ${order} LIMIT ?`, examId, limit);
  return rows.map(toQuestion);
}

export function getQuestion(db: Db, id: number): Question | null {
  const r = get<QuestionRow>(db, 'SELECT * FROM questions WHERE id = ?', id);
  return r ? toQuestion(r) : null;
}

export function countBySubject(db: Db, examId: number): { subject: string; count: number }[] {
  return all<{ subject: string; count: number }>(
    db,
    'SELECT subject, COUNT(*) AS count FROM questions WHERE exam_id = ? GROUP BY subject ORDER BY subject',
    examId,
  );
}
