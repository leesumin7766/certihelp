import type { Db } from '../db';
import { type Summary, SummaryInput } from '../schema';
import { all, assertExam, get, nowIso, parseOrThrow } from './util';

interface SummaryRow {
  id: number;
  exam_id: number;
  title: string;
  markdown: string;
  created_at: string;
}

function toSummary(r: SummaryRow): Summary {
  return { id: r.id, examId: r.exam_id, title: r.title, markdown: r.markdown, createdAt: r.created_at };
}

export function saveSummary(db: Db, examId: number, input: SummaryInput): Summary {
  assertExam(db, examId);
  const v = parseOrThrow(SummaryInput, input);
  const res = db
    .prepare('INSERT INTO summaries (exam_id, title, markdown, created_at) VALUES (?, ?, ?, ?)')
    .run(examId, v.title, v.markdown, nowIso());
  return getSummary(db, Number(res.lastInsertRowid))!;
}

export function getSummary(db: Db, id: number): Summary | null {
  const r = get<SummaryRow>(db, 'SELECT * FROM summaries WHERE id = ?', id);
  return r ? toSummary(r) : null;
}

export function listSummaries(db: Db, examId: number): Summary[] {
  return all<SummaryRow>(db, 'SELECT * FROM summaries WHERE exam_id = ? ORDER BY id DESC', examId).map(toSummary);
}
