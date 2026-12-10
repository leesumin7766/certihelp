import type { InStatement, ResultSet } from '@libsql/client';
import type { ZodType } from 'zod';
import { type Conn, type Db, withTx } from '../db';
import { formatIssues } from '../schema';

export type Param = string | number | bigint | null;

export function nowIso(): string {
  return new Date().toISOString();
}

export async function all<T>(db: Conn, sql: string, ...params: Param[]): Promise<T[]> {
  const r = await db.execute({ sql, args: params });
  return r.rows as unknown as T[];
}

export async function get<T>(db: Conn, sql: string, ...params: Param[]): Promise<T | undefined> {
  const rows = await all<T>(db, sql, ...params);
  return rows[0];
}

/**
 * Runs statements atomically in one transaction, without reading in between.
 * Use it when every statement is known up front. Foreign keys are re-enabled first (see withTx).
 */
export async function batch(db: Db, stmts: InStatement[]): Promise<ResultSet[]> {
  if (stmts.length === 0) return [];
  await db.execute('PRAGMA foreign_keys = ON');
  return db.batch(stmts, 'write');
}

export function parseOrThrow<T>(schema: ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new Error(formatIssues(r.error));
  return r.data;
}

export async function examExists(db: Conn, examId: number): Promise<boolean> {
  return (await get(db, 'SELECT 1 AS x FROM exams WHERE id = ?', examId)) !== undefined;
}

export async function assertExam(db: Conn, examId: number): Promise<void> {
  if (!(await examExists(db, examId))) throw new Error(`exam not found: ${examId}`);
}
