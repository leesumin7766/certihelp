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

export async function saveSummary(db: Db, examId: number, input: SummaryInput): Promise<Summary> {
  await assertExam(db, examId);
  const v = parseOrThrow(SummaryInput, input);
  const res = await db.execute({
    sql: 'INSERT INTO summaries (exam_id, title, markdown, created_at) VALUES (?, ?, ?, ?) RETURNING *',
    args: [examId, v.title, v.markdown, nowIso()],
  });
  return toSummary(res.rows[0] as unknown as SummaryRow);
}

export async function getSummary(db: Db, id: number): Promise<Summary | null> {
  const r = await get<SummaryRow>(db, 'SELECT * FROM summaries WHERE id = ?', id);
  return r ? toSummary(r) : null;
}

export async function listSummaries(db: Db, examId: number): Promise<Summary[]> {
  return (await all<SummaryRow>(db, 'SELECT * FROM summaries WHERE exam_id = ? ORDER BY id DESC', examId)).map(
    toSummary,
  );
}
