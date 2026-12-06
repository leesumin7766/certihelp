import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { E2E_DB } from './paths';

/** Every row of every user table, as JSON text. Used to prove a secret was never persisted. */
function dumpAllRows(db: DatabaseSync): string {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as { name: string }[];
  return tables
    .map((t) => `${t.name}:${JSON.stringify(db.prepare(`SELECT * FROM "${t.name}"`).all())}`)
    .join('\n');
}

/**
 * Returns where `needle` appears: in any table's rows, or as raw bytes in the database file or its WAL.
 * An empty array means the value is not stored anywhere in the database.
 */
export function findInDatabase(needle: string): string[] {
  const hits: string[] = [];
  const db = new DatabaseSync(E2E_DB);
  try {
    if (dumpAllRows(db).includes(needle)) hits.push('table rows');
  } finally {
    db.close();
  }
  for (const file of [E2E_DB, `${E2E_DB}-wal`]) {
    if (existsSync(file) && readFileSync(file).includes(Buffer.from(needle, 'utf8'))) hits.push(file);
  }
  return hits;
}

/** Rows of one exam's questions with their created_by marker (verifies how questions were stored). */
export function questionRowsForExam(examId: number): { question: string; created_by: string }[] {
  const db = new DatabaseSync(E2E_DB);
  try {
    return db
      .prepare('SELECT question, created_by FROM questions WHERE exam_id = ? ORDER BY id')
      .all(examId) as { question: string; created_by: string }[];
  } finally {
    db.close();
  }
}
