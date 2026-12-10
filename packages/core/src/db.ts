import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Db = DatabaseSync;

const here = dirname(fileURLToPath(import.meta.url)); // <repo>/packages/core/src
const DEFAULT_DB_PATH = resolve(here, '../../../data/certihelp.db');

type Migration = string | ((db: Db) => void);

/** Ordered migrations. Index i upgrades user_version i -> i+1. Never edit a shipped entry. */
const MIGRATIONS: Migration[] = [
  `
  CREATE TABLE IF NOT EXISTS exams (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    description   TEXT,
    subjects      TEXT NOT NULL DEFAULT '[]',
    time_limit_min INTEGER NOT NULL DEFAULT 60,
    pass_score    INTEGER NOT NULL DEFAULT 60,
    created_at    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS materials (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    exam_id    INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    content    TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS material_chunks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    material_id INTEGER NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    exam_id     INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    seq         INTEGER NOT NULL,
    content     TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_material_chunks_exam ON material_chunks(exam_id);

  CREATE VIRTUAL TABLE IF NOT EXISTS materials_fts USING fts5(
    content,
    material_id UNINDEXED,
    exam_id UNINDEXED,
    tokenize = 'trigram'
  );

  CREATE TABLE IF NOT EXISTS questions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    exam_id     INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    subject     TEXT NOT NULL,
    type        TEXT NOT NULL CHECK (type IN ('multiple_choice', 'short_answer')),
    question    TEXT NOT NULL,
    choices     TEXT NOT NULL DEFAULT '[]',
    answer      TEXT NOT NULL,
    explanation TEXT NOT NULL DEFAULT '',
    difficulty  TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
    source_ref  TEXT,
    created_by  TEXT NOT NULL CHECK (created_by IN ('mcp', 'api', 'import')),
    created_at  TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_questions_exam_subject ON questions(exam_id, subject);

  CREATE TABLE IF NOT EXISTS attempts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    exam_id     INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    mode        TEXT NOT NULL CHECK (mode IN ('practice', 'mock')),
    started_at  TEXT NOT NULL,
    finished_at TEXT,
    score       INTEGER,
    correct     INTEGER,
    total       INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_attempts_exam ON attempts(exam_id);

  CREATE TABLE IF NOT EXISTS attempt_questions (
    attempt_id  INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    position    INTEGER NOT NULL,
    PRIMARY KEY (attempt_id, question_id)
  );

  CREATE TABLE IF NOT EXISTS attempt_answers (
    attempt_id  INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    selected    TEXT,            -- JSON-encoded (number | string | null)
    is_correct  INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
    answered_at TEXT NOT NULL,
    seq         INTEGER NOT NULL, -- global monotonic order of recording, used for "most recent"
    PRIMARY KEY (attempt_id, question_id)
  );
  CREATE INDEX IF NOT EXISTS idx_attempt_answers_question_seq ON attempt_answers(question_id, seq);

  CREATE TABLE IF NOT EXISTS summaries (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    exam_id    INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    markdown   TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_summaries_exam ON summaries(exam_id);
  `,
  // v2: attempts can be abandoned ("새로 시작") instead of left "진행 중" forever.
  // Databases created before this version have no column; the check makes the step safe to re-run.
  (db) => {
    if (!hasColumn(db, 'attempts', 'abandoned')) {
      db.exec('ALTER TABLE attempts ADD COLUMN abandoned INTEGER NOT NULL DEFAULT 0 CHECK (abandoned IN (0, 1))');
    }
  },
];

function hasColumn(db: Db, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return cols.some((c) => c.name === column);
}

/** Opens (and creates if needed) the database and runs migrations. */
export function openDb(path?: string): Db {
  const p = path ?? process.env.CERTIHELP_DB ?? DEFAULT_DB_PATH;
  const isMemory = p === ':memory:';
  if (!isMemory) mkdirSync(dirname(resolve(p)), { recursive: true });
  const db = new DatabaseSync(p);
  db.exec('PRAGMA foreign_keys = ON');
  if (!isMemory) {
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA busy_timeout = 5000'); // web app and MCP server share the file
  }
  migrate(db);
  return db;
}

/** Applies pending migrations. Safe to call repeatedly. */
export function migrate(db: Db): void {
  const current = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      const step = MIGRATIONS[v];
      if (typeof step === 'string') db.exec(step);
      else step(db);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
