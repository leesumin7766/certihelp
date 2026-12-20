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

export async function saveSummary(db: Db, userId: string, examId: number, input: SummaryInput): Promise<Summary> {
  await assertExam(db, userId, examId);
  const v = parseOrThrow(SummaryInput, input);
  const res = await db.execute({
    sql: 'INSERT INTO summaries (exam_id, title, markdown, created_at) VALUES (?, ?, ?, ?) RETURNING *',
    args: [examId, v.title, v.markdown, nowIso()],
  });
  return toSummary(res.rows[0] as unknown as SummaryRow);
}

/** The summary, or null when it does not exist or its exam belongs to another user. */
export async function getSummary(db: Db, userId: string, id: number): Promise<Summary | null> {
  const r = await get<SummaryRow>(
    db,
    `SELECT s.* FROM summaries s JOIN exams e ON e.id = s.exam_id
      WHERE s.id = ? AND e.user_id = ?`,
    id,
    userId,
  );
  return r ? toSummary(r) : null;
}

export async function listSummaries(db: Db, userId: string, examId: number): Promise<Summary[]> {
  await assertExam(db, userId, examId);
  return (await all<SummaryRow>(db, 'SELECT * FROM summaries WHERE exam_id = ? ORDER BY id DESC', examId)).map(
    toSummary,
  );
}

/** Deletes a summary the user owns. Returns false when it does not exist or belongs to another user. */
export async function deleteSummary(db: Db, userId: string, summaryId: number): Promise<boolean> {
  if (!(await getSummary(db, userId, summaryId))) return false;
  await db.execute({ sql: 'DELETE FROM summaries WHERE id = ?', args: [summaryId] });
  return true;
}
