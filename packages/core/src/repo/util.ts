import type { ZodType } from 'zod';
import type { Db } from '../db';
import { formatIssues } from '../schema';

export type Param = string | number | bigint | null;

export function nowIso(): string {
  return new Date().toISOString();
}

export function all<T>(db: Db, sql: string, ...params: Param[]): T[] {
  return db.prepare(sql).all(...params) as unknown as T[];
}

export function get<T>(db: Db, sql: string, ...params: Param[]): T | undefined {
  return db.prepare(sql).get(...params) as unknown as T | undefined;
}

/** Runs fn inside a transaction; rolls back on throw. Do not nest. */
export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function parseOrThrow<T>(schema: ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new Error(formatIssues(r.error));
  return r.data;
}

export function examExists(db: Db, examId: number): boolean {
  return get(db, 'SELECT 1 AS x FROM exams WHERE id = ?', examId) !== undefined;
}

export function assertExam(db: Db, examId: number): void {
  if (!examExists(db, examId)) throw new Error(`exam not found: ${examId}`);
}
