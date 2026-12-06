import { describe, it, expect } from 'vitest';
import { openDb, migrate } from '../src/index';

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
});
