import { existsSync, readFileSync } from 'node:fs';
import { type Client, createClient } from '@libsql/client';
import { E2E_DB, E2E_DB_URL } from './paths';

/** Every row of every user table, as JSON text. Used to prove a secret was never persisted. */
async function dumpAllRows(db: Client): Promise<string> {
  const tables = (
    await db.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
  ).rows;
  const parts: string[] = [];
  for (const t of tables) {
    const rows = (await db.execute(`SELECT * FROM "${String(t.name)}"`)).rows;
    parts.push(`${String(t.name)}:${JSON.stringify(rows.map((r) => Object.values(r).map(String)))}`);
  }
  return parts.join('\n');
}

/**
 * Returns where `needle` appears: in any table's rows, or as raw bytes in the database file or its WAL.
 * An empty array means the value is not stored anywhere in the database.
 */
export async function findInDatabase(needle: string): Promise<string[]> {
  const hits: string[] = [];
  const db = createClient({ url: E2E_DB_URL, intMode: 'number' });
  try {
    if ((await dumpAllRows(db)).includes(needle)) hits.push('table rows');
  } finally {
    db.close();
  }
  for (const file of [E2E_DB, `${E2E_DB}-wal`]) {
    if (existsSync(file) && readFileSync(file).includes(Buffer.from(needle, 'utf8'))) hits.push(file);
  }
  return hits;
}

/** Rows of one exam's questions with their created_by marker (verifies how questions were stored). */
export async function questionRowsForExam(examId: number): Promise<{ question: string; created_by: string }[]> {
  const db = createClient({ url: E2E_DB_URL, intMode: 'number' });
  try {
    const res = await db.execute({
      sql: 'SELECT question, created_by FROM questions WHERE exam_id = ? ORDER BY id',
      args: [examId],
    });
    return res.rows.map((r) => ({ question: String(r.question), created_by: String(r.created_by) }));
  } finally {
    db.close();
  }
}
