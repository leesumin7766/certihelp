import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, migrate, createExam, listAttempts, startAttempt, saveQuestions } from '../src/index';

const TABLES = [
  'exams', 'materials', 'material_chunks', 'materials_fts', 'questions',
  'attempts', 'attempt_questions', 'attempt_answers', 'summaries',
];

describe('db', () => {
  it('TC-CORE-01 creates all tables on a new DB and migrations are idempotent', () => {
    const db = openDb(':memory:');
    const names = (db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table')").all() as { name: string }[])
      .map((r) => r.name);
    for (const t of TABLES) expect(names).toContain(t);
    expect((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBeGreaterThan(0);

    expect(() => migrate(db)).not.toThrow();
    expect(() => migrate(db)).not.toThrow();
    db.close();
  });

  it('TC-CORE-01 enables foreign keys', () => {
    const db = openDb(':memory:');
    expect((db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys).toBe(1);
    db.close();
  });

  it('TC-CORE-01 upgrades a v1 database file (no abandoned column) and keeps its data', () => {
    const dir = mkdtempSync(join(tmpdir(), 'certihelp-mig-'));
    const file = join(dir, 'old.db');
    try {
      // Build a v2 DB, then turn it into the v1 shape: drop the column and set user_version back to 1.
      const fresh = openDb(file);
      const examId = createExam(fresh, { name: '이전 시험' }).id;
      const qid = saveQuestions(fresh, examId, [{ subject: 'A', type: 'multiple_choice', question: 'q', choices: ['a', 'b'], answer: 1 }], 'mcp').saved[0].id;
      const att = startAttempt(fresh, examId, 'practice', [qid]);
      fresh.exec('ALTER TABLE attempts DROP COLUMN abandoned');
      fresh.exec('PRAGMA user_version = 1');
      fresh.close();

      const legacy = new DatabaseSync(file);
      expect((legacy.prepare('PRAGMA table_info(attempts)').all() as { name: string }[]).map((c) => c.name)).not.toContain('abandoned');
      legacy.close();

      const db = openDb(file);
      const cols = (db.prepare('PRAGMA table_info(attempts)').all() as { name: string; dflt_value: string | null }[]);
      const col = cols.find((c) => c.name === 'abandoned');
      expect(col).toBeDefined();
      expect(col!.dflt_value).toBe('0');
      expect((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(2);
      expect(listAttempts(db, examId).map((a) => a.id)).toEqual([att.id]);
      expect(listAttempts(db, examId)[0].abandoned).toBe(false);
      // Running migrations again on the upgraded file is a no-op.
      expect(() => migrate(db)).not.toThrow();
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
