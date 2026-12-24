import { createClient, type Client, type Transaction } from '@libsql/client';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedCertifications } from './catalog';
import { traceClient } from './db-trace';

/** Connection handle. Local file (`file:`), in-memory (`:memory:`) or remote Turso (`libsql://`). */
export type Db = Client;
/** Either the connection or an open transaction; repo helpers accept both. */
export type Conn = Db | Transaction;

const here = dirname(fileURLToPath(import.meta.url)); // <repo>/packages/core/src
const DEFAULT_DB_FILE = resolve(here, '../../../data/certihelp.db');

export interface OpenDbOptions {
  /** libSQL URL (`file:...`, `:memory:`, `libsql://...`). Overrides the env variables. */
  url?: string;
  /** Auth token for remote databases. Overrides TURSO_AUTH_TOKEN. */
  authToken?: string;
  /**
   * Local file used when neither the argument nor the env variables give a URL.
   * Defaults to <repo>/data/certihelp.db. Hosts that bundle this package (Next.js) pass
   * their own path, because import.meta.url does not point at the source tree there.
   */
  defaultFile?: string;
  /**
   * Apply migrations only up to this version (1-based), then stop. For migration tests that seed an older schema.
   * Omitted in the app: every pending migration runs.
   */
  upToVersion?: number;
}

/** Scheme-prefixed value (`file:`, `libsql:`, `https:`) or `:memory:`; anything else is a file path. */
function isUrl(value: string): boolean {
  return value === ':memory:' || /^[a-z][a-z0-9+.-]+:/i.test(value);
}

function normalizeUrl(value: string): string {
  if (isUrl(value)) return value;
  // Plain paths (legacy CERTIHELP_DB) become absolute file: URLs with forward slashes,
  // e.g. "C:\\Users\\me\\data.db" -> "file:C:/Users/me/data.db".
  return `file:${resolve(value).replace(/\\/g, '/')}`;
}

/** Resolves the connection URL: opts.url -> CERTIHELP_DB_URL -> TURSO_DATABASE_URL -> CERTIHELP_DB -> default file. */
export function resolveDbUrl(opts: OpenDbOptions = {}): string {
  const env = process.env;
  for (const candidate of [opts.url, env.CERTIHELP_DB_URL, env.TURSO_DATABASE_URL]) {
    if (candidate && candidate.trim()) return normalizeUrl(candidate.trim());
  }
  if (env.CERTIHELP_DB && env.CERTIHELP_DB.trim()) return normalizeUrl(env.CERTIHELP_DB.trim());
  return normalizeUrl(opts.defaultFile ?? DEFAULT_DB_FILE);
}

/** Connection settings with the same resolution as openDb (URL and auth token). For other clients of the same DB. */
export function getDbConfig(opts: OpenDbOptions = {}): { url: string; authToken?: string } {
  return { url: resolveDbUrl(opts), authToken: opts.authToken ?? process.env.TURSO_AUTH_TOKEN };
}

/** Local file path behind a `file:` URL, or null for `:memory:` and remote URLs. */
function localFilePath(url: string): string | null {
  if (url === ':memory:') return null;
  if (url.startsWith('file://')) return fileURLToPath(url);
  if (url.startsWith('file:')) return url.slice('file:'.length);
  return null;
}

type Migration = string | ((t: Transaction) => Promise<void>);

/**
 * Ordered migrations. Entry i (0-based) is version i+1, recorded in `_migrations`.
 * Never edit a shipped entry; append new ones.
 */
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
  async (t) => {
    const cols = (await t.execute('PRAGMA table_info(attempts)')).rows;
    if (!cols.some((c) => c.name === 'abandoned')) {
      await t.execute(
        'ALTER TABLE attempts ADD COLUMN abandoned INTEGER NOT NULL DEFAULT 0 CHECK (abandoned IN (0, 1))',
      );
    }
  },
  // v3: Better Auth tables (user, session, account, verification).
  // This is the output of Better Auth's own schema compiler for the sqlite dialect with emailAndPassword enabled
  // (getMigrations(options).compileMigrations()). Runtime auto-migration is never used.
  `
  create table "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);

  create table "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);

  create table "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);

  create table "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);

  create index "session_userId_idx" on "session" ("userId");

  create index "account_userId_idx" on "account" ("userId");

  create index "verification_identifier_idx" on "verification" ("identifier");
  `,
  // v4: every exam belongs to a user. Rows created before accounts existed keep user_id NULL until
  // claimOrphanExams runs (first sign-up). The column check makes the step safe to re-run.
  async (t) => {
    const cols = (await t.execute('PRAGMA table_info(exams)')).rows;
    if (!cols.some((c) => c.name === 'user_id')) {
      await t.execute('ALTER TABLE exams ADD COLUMN user_id TEXT REFERENCES "user"(id) ON DELETE CASCADE');
    }
    await t.execute('CREATE INDEX IF NOT EXISTS idx_exams_user ON exams(user_id)');
  },
  // v5: remote MCP OAuth tables of Better Auth's jwt and oauth-provider plugins (apps/web/lib/auth.ts). SQL is the
  // output of Better Auth's schema compiler (getMigrations(options).compileMigrations()) against a database that
  // already has v1-v4, pasted verbatim. The step is skipped when the tables exist, so running it again is a no-op.
  async (t) => {
    const present = await t.execute(
      "SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'oauthClient'",
    );
    if (present.rows.length > 0) return;
    await t.executeMultiple(V5_OAUTH_SQL);
  },
  // v6: roles and bans of Better Auth's admin plugin (apps/web/lib/auth.ts). The ALTER statements are the output of
  // Better Auth's schema compiler (getMigrations(options).compileMigrations()) against a database at v1-v5, pasted
  // verbatim. Each one is guarded by a column check, so running the step again is a no-op.
  // Then, in the same step:
  //  - every existing user gets role 'user';
  //  - ONE-TIME production seed: the account admin@certihelp.test becomes an admin. It lives only in this step, which
  //    is recorded in _migrations and never runs again. Later admins come from ADMIN_EMAILS or the /admin page.
  async (t) => {
    for (const [table, column, sql] of V6_ADMIN_ALTERS) {
      const cols = (await t.execute(`PRAGMA table_info("${table}")`)).rows;
      if (!cols.some((c) => c.name === column)) await t.execute(sql);
    }
    await t.execute(`UPDATE "user" SET role = 'user' WHERE role IS NULL`);
    // ONE-TIME production seed (see the comment above). Do not copy this line into a later migration.
    await t.execute(`UPDATE "user" SET role = 'admin' WHERE email = 'admin@certihelp.test'`);
  },
  // v7: dashboard and exam schedules (docs/DESIGN-dashboard.md section 5). Tables are created with IF NOT EXISTS;
  // the exams.cert_id column is added only when missing. The IT certification catalog is seeded in the same step, with
  // insert-if-missing semantics (catalog.ts), so later admin edits are never overwritten. No exam sessions are seeded.
  async (t) => {
    await t.executeMultiple(V7_SQL);
    const cols = (await t.execute('PRAGMA table_info(exams)')).rows;
    if (!cols.some((c) => c.name === 'cert_id')) {
      await t.execute('ALTER TABLE exams ADD COLUMN cert_id INTEGER REFERENCES certifications(id) ON DELETE SET NULL');
    }
    await t.execute('CREATE INDEX IF NOT EXISTS idx_exams_cert ON exams(cert_id)');
    await seedCertifications(t, new Date().toISOString());
  },
  // v8: favorites (관심 자격증) and the personal calendar feed token (/api/calendar/me.ics). Both rows belong to a user
  // and are removed with the account (deleteUserData). The token is random per user; regenerating it replaces the row.
  async (t) => {
    await t.executeMultiple(V8_SQL);
  },
  // v9, qnet-sync step (docs/DESIGN-dashboard.md section 4, D2): the official schedule sync. Guarded, so it can run on any
  // database regardless of other migrations: adds exam_sessions.extra_reg_windows when missing, then sets the Q-Net
  // grade keys of the three IT engineer certifications where they are still NULL (admin values are never overwritten).
  migrateQnetSyncStep,
  // v10, pass judgement (합격 판정, docs/UX-REVIEW-2026-12.md #3): the verdict and the 과락 subjects are stored when an
  // attempt finishes. Nullable and guarded: attempts finished before this version are judged when they are shown.
  migrateAttemptJudgementStep,
  // v11, shared question bank (docs/UX-REVIEW-2026-12.md #1): admin-curated questions per certification live in the same
  // `questions` table (scope 'shared', exam_id NULL, cert_id set), so attempts, answers and wrong notes keep working.
  // exam_id had to become nullable, which SQLite cannot do with ALTER: the table is rebuilt in this step (see
  // migrateSharedBankStep). Question reports are new.
  migrateSharedBankStep,
  // v12, predicted sessions and drafts (docs/UX-REVIEW-2026-12.md #2, #5): goals may point at a predicted round
  // (pred_* columns, linked to the real session once it is published) and get a notice when the date changes.
  // exam_sessions.is_draft hides admin drafts (copied from last year) from users until they are saved. Guarded.
  migrateDraftsAndPredictionsStep,
  // v13, real-format mock exams and the daily practice set (docs/UX-REVIEW-2026-12.md #7, #9). attempts.kind says what a
  // run was for ('daily', 'full', 'quick'; NULL for ordinary runs). attempts.time_limit_min keeps the time a mock plan
  // gave, so a resumed mock keeps its timer. Both columns are nullable and guarded.
  migrateAttemptPlanStep,
];

const V8_SQL = `
  CREATE TABLE IF NOT EXISTS user_favorites (
    user_id    TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    cert_id    INTEGER NOT NULL REFERENCES certifications(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, cert_id)
  );

  CREATE TABLE IF NOT EXISTS user_calendar_tokens (
    user_id    TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
    token      TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );
`;

async function migrateAttemptJudgementStep(t: Transaction): Promise<void> {
  const cols = (await t.execute('PRAGMA table_info(attempts)')).rows;
  if (!cols.some((c) => c.name === 'passed')) {
    await t.execute('ALTER TABLE attempts ADD COLUMN passed INTEGER CHECK (passed IN (0, 1))');
  }
  if (!cols.some((c) => c.name === 'failed_subjects')) {
    await t.execute('ALTER TABLE attempts ADD COLUMN failed_subjects TEXT');
  }
}

async function migrateAttemptPlanStep(t: Transaction): Promise<void> {
  const cols = (await t.execute('PRAGMA table_info(attempts)')).rows;
  if (!cols.some((c) => c.name === 'kind')) {
    await t.execute("ALTER TABLE attempts ADD COLUMN kind TEXT CHECK (kind IN ('daily', 'full', 'quick'))");
  }
  if (!cols.some((c) => c.name === 'time_limit_min')) {
    await t.execute('ALTER TABLE attempts ADD COLUMN time_limit_min INTEGER');
  }
}

async function migrateDraftsAndPredictionsStep(t: Transaction): Promise<void> {
  const sessionCols = (await t.execute('PRAGMA table_info(exam_sessions)')).rows;
  if (!sessionCols.some((c) => c.name === 'is_draft')) {
    await t.execute('ALTER TABLE exam_sessions ADD COLUMN is_draft INTEGER NOT NULL DEFAULT 0 CHECK (is_draft IN (0, 1))');
  }
  const goalCols = (await t.execute('PRAGMA table_info(user_goals)')).rows;
  const goalAlters: [column: string, sql: string][] = [
    ['pred_year', 'ALTER TABLE user_goals ADD COLUMN pred_year INTEGER'],
    ['pred_round', 'ALTER TABLE user_goals ADD COLUMN pred_round INTEGER'],
    ['pred_stage', "ALTER TABLE user_goals ADD COLUMN pred_stage TEXT CHECK (pred_stage IN ('written', 'practical', 'single'))"],
    ['date_change_notice', 'ALTER TABLE user_goals ADD COLUMN date_change_notice TEXT'],
  ];
  for (const [column, sql] of goalAlters) {
    if (!goalCols.some((c) => c.name === column)) await t.execute(sql);
  }
  await t.execute('CREATE INDEX IF NOT EXISTS idx_exam_sessions_cert_year ON exam_sessions(cert_id, year)');
}

const V11_QUESTION_COLUMNS =
  'id, exam_id, subject, type, question, choices, answer, explanation, difficulty, source_ref, created_by, created_at';

/**
 * v11: shared question bank. Guarded: a database that already has `questions.scope` skips the rebuild.
 *
 * `questions.exam_id` is NOT NULL in v10 and shared rows have none, so the table is rebuilt. Dropping `questions` while
 * foreign keys are on would cascade into attempt_questions and attempt_answers (ON DELETE CASCADE) and destroy the
 * history. So the two child tables are copied aside and dropped first (nothing references them then), `questions` is
 * rebuilt and renamed into place, and the child tables are recreated from their v10 definitions and refilled. Every
 * id is copied as is, so attempts, answers and wrong notes keep pointing at the same rows. One transaction.
 */
async function migrateSharedBankStep(t: Transaction): Promise<void> {
  const cols = (await t.execute('PRAGMA table_info(questions)')).rows;
  if (!cols.some((c) => c.name === 'scope')) {
    await t.executeMultiple(`
      CREATE TABLE questions_v11 (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        exam_id     INTEGER REFERENCES exams(id) ON DELETE CASCADE,
        subject     TEXT NOT NULL,
        type        TEXT NOT NULL CHECK (type IN ('multiple_choice', 'short_answer')),
        question    TEXT NOT NULL,
        choices     TEXT NOT NULL DEFAULT '[]',
        answer      TEXT NOT NULL,
        explanation TEXT NOT NULL DEFAULT '',
        difficulty  TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
        source_ref  TEXT,
        created_by  TEXT NOT NULL CHECK (created_by IN ('mcp', 'api', 'import')),
        created_at  TEXT NOT NULL,
        cert_id     INTEGER REFERENCES certifications(id) ON DELETE CASCADE,
        scope       TEXT NOT NULL DEFAULT 'personal' CHECK (scope IN ('personal', 'shared')),
        status      TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'hidden')),
        reviewed_by TEXT,
        reviewed_at TEXT,
        seed_key    TEXT UNIQUE,
        CHECK (
          (scope = 'personal' AND exam_id IS NOT NULL AND cert_id IS NULL)
          OR (scope = 'shared' AND exam_id IS NULL AND cert_id IS NOT NULL)
        )
      );
      INSERT INTO questions_v11 (${V11_QUESTION_COLUMNS}) SELECT ${V11_QUESTION_COLUMNS} FROM questions;

      CREATE TABLE attempt_questions_v11 AS SELECT * FROM attempt_questions;
      CREATE TABLE attempt_answers_v11 AS SELECT * FROM attempt_answers;

      DROP TABLE attempt_answers;
      DROP TABLE attempt_questions;
      DROP TABLE questions;
      ALTER TABLE questions_v11 RENAME TO questions;

      CREATE TABLE attempt_questions (
        attempt_id  INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
        question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        position    INTEGER NOT NULL,
        PRIMARY KEY (attempt_id, question_id)
      );
      INSERT INTO attempt_questions SELECT * FROM attempt_questions_v11;
      DROP TABLE attempt_questions_v11;

      CREATE TABLE attempt_answers (
        attempt_id  INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
        question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        selected    TEXT,
        is_correct  INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
        answered_at TEXT NOT NULL,
        seq         INTEGER NOT NULL,
        PRIMARY KEY (attempt_id, question_id)
      );
      INSERT INTO attempt_answers SELECT * FROM attempt_answers_v11;
      DROP TABLE attempt_answers_v11;
      CREATE INDEX IF NOT EXISTS idx_attempt_answers_question_seq ON attempt_answers(question_id, seq);

      CREATE INDEX IF NOT EXISTS idx_questions_exam_subject ON questions(exam_id, subject);
      CREATE INDEX IF NOT EXISTS idx_questions_cert_status ON questions(cert_id, status);
    `);
  }
  await t.executeMultiple(`
    CREATE TABLE IF NOT EXISTS question_reports (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      user_id     TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
      reason      TEXT NOT NULL CHECK (reason IN ('wrong_answer', 'typo', 'unclear', 'other')),
      comment     TEXT,
      created_at  TEXT NOT NULL,
      resolved_at TEXT,
      resolved_by TEXT REFERENCES "user"(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_question_reports_question ON question_reports(question_id);
    -- One open report per user and question (a resolved one does not block a new report).
    CREATE UNIQUE INDEX IF NOT EXISTS idx_question_reports_open
      ON question_reports(question_id, user_id) WHERE resolved_at IS NULL;
  `);
}

const QNET_SOURCE_CODE_BACKFILL: [slug: string, sourceCode: string][] = [
  ['info-processing-engineer', 'T:기사'],
  ['info-processing-industrial-engineer', 'T:산업기사'],
];

async function migrateQnetSyncStep(t: Transaction): Promise<void> {
  const cols = (await t.execute('PRAGMA table_info(exam_sessions)')).rows;
  if (!cols.some((c) => c.name === 'extra_reg_windows')) {
    await t.execute('ALTER TABLE exam_sessions ADD COLUMN extra_reg_windows TEXT');
  }
  for (const [slug, sourceCode] of QNET_SOURCE_CODE_BACKFILL) {
    await t.execute({
      sql: 'UPDATE certifications SET source_code = ? WHERE slug = ? AND source_code IS NULL',
      args: [sourceCode, slug],
    });
  }
}

const V7_SQL = `
  CREATE TABLE IF NOT EXISTS certifications (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    slug           TEXT NOT NULL UNIQUE,
    name           TEXT NOT NULL,
    category       TEXT NOT NULL DEFAULT 'IT',
    organizer      TEXT,
    grade          TEXT,
    subjects       TEXT NOT NULL DEFAULT '[]',   -- JSON [{name, questionCount}]
    question_count INTEGER,
    time_limit_min INTEGER,
    pass_rule      TEXT,                         -- JSON {average, perSubjectMin}
    official_url   TEXT,
    source         TEXT NOT NULL CHECK (source IN ('qnet', 'manual')),
    source_code    TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS exam_sessions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    cert_id     INTEGER NOT NULL REFERENCES certifications(id) ON DELETE CASCADE,
    year        INTEGER NOT NULL,
    round       INTEGER NOT NULL,
    stage       TEXT NOT NULL DEFAULT 'single' CHECK (stage IN ('written', 'practical', 'single')),
    reg_start   TEXT,
    reg_end     TEXT,
    exam_start  TEXT NOT NULL,
    exam_end    TEXT,
    result_date TEXT,
    source      TEXT NOT NULL CHECK (source IN ('qnet', 'manual')),
    source_url  TEXT,
    checked_at  TEXT,
    UNIQUE (cert_id, year, round, stage)
  );
  CREATE INDEX IF NOT EXISTS idx_exam_sessions_reg_end ON exam_sessions(reg_end);

  CREATE TABLE IF NOT EXISTS user_goals (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    cert_id     INTEGER NOT NULL REFERENCES certifications(id) ON DELETE CASCADE,
    session_id  INTEGER REFERENCES exam_sessions(id) ON DELETE SET NULL,
    target_date TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'applied', 'passed', 'failed')),
    exam_id     INTEGER REFERENCES exams(id) ON DELETE SET NULL,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_user_goals_user ON user_goals(user_id);

  -- Written by the sync job (D2). Created now so the schema is complete; nothing writes to it yet.
  CREATE TABLE IF NOT EXISTS sync_runs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    source      TEXT NOT NULL,
    started_at  TEXT NOT NULL,
    finished_at TEXT,
    ok          INTEGER CHECK (ok IN (0, 1)),
    inserted    INTEGER NOT NULL DEFAULT 0,
    updated     INTEGER NOT NULL DEFAULT 0,
    error       TEXT
  );
`;

const V6_ADMIN_ALTERS: [table: string, column: string, sql: string][] = [
  ['user', 'role', 'alter table "user" add column "role" text;'],
  ['user', 'banned', 'alter table "user" add column "banned" integer default 0;'],
  ['user', 'banReason', 'alter table "user" add column "banReason" text;'],
  ['user', 'banExpires', 'alter table "user" add column "banExpires" date;'],
  ['session', 'impersonatedBy', 'alter table "session" add column "impersonatedBy" text;'],
];

const V5_OAUTH_SQL = `
  create table "jwks" ("id" text not null primary key, "publicKey" text not null, "privateKey" text not null, "createdAt" date not null, "expiresAt" date, "alg" text, "crv" text);

  create table "oauthClient" ("id" text not null primary key, "clientId" text not null unique, "clientSecret" text, "clientDiscoveryId" text, "disabled" integer, "skipConsent" integer, "enableEndSession" integer, "subjectType" text, "scopes" text, "clientCredentialsScopes" text, "userId" text references "user" ("id") on delete cascade, "createdAt" date, "updatedAt" date, "name" text, "uri" text, "icon" text, "contacts" text, "tos" text, "policy" text, "softwareId" text, "softwareVersion" text, "softwareStatement" text, "redirectUris" text not null, "postLogoutRedirectUris" text, "backchannelLogoutUri" text, "backchannelLogoutSessionRequired" integer, "tokenEndpointAuthMethod" text, "applicationType" text, "jwks" text, "jwksUri" text, "grantTypes" text, "responseTypes" text, "requirePKCE" integer, "dpopBoundAccessTokens" integer, "referenceId" text, "metadata" text);

  create table "oauthResource" ("id" text not null primary key, "identifier" text not null unique, "name" text not null, "accessTokenTtl" integer, "refreshTokenTtl" integer, "signingAlgorithm" text, "signingKeyId" text, "allowedScopes" text, "customClaims" text, "dpopBoundAccessTokensRequired" integer, "disabled" integer, "createdAt" date, "updatedAt" date, "policyVersion" integer, "metadata" text);

  create table "oauthClientResource" ("id" text not null primary key, "clientId" text not null references "oauthClient" ("clientId") on delete cascade, "resourceId" text not null references "oauthResource" ("identifier") on delete cascade, "metadata" text, "createdAt" date);

  create table "oauthRefreshToken" ("id" text not null primary key, "token" text not null unique, "clientId" text not null references "oauthClient" ("clientId") on delete cascade, "sessionId" text references "session" ("id") on delete set null, "userId" text not null references "user" ("id") on delete cascade, "referenceId" text, "authorizationCodeId" text, "resources" text, "requestedUserInfoClaims" text, "expiresAt" date not null, "createdAt" date not null, "revoked" date, "rotatedAt" date, "rotationReplayResponse" text, "rotationReplayExpiresAt" date, "authTime" date, "confirmation" text, "scopes" text not null);

  create table "oauthAccessToken" ("id" text not null primary key, "token" text not null unique, "clientId" text not null references "oauthClient" ("clientId") on delete cascade, "sessionId" text references "session" ("id") on delete set null, "userId" text references "user" ("id") on delete cascade, "referenceId" text, "authorizationCodeId" text, "resources" text, "requestedUserInfoClaims" text, "refreshId" text references "oauthRefreshToken" ("id") on delete cascade, "expiresAt" date not null, "createdAt" date not null, "revoked" date, "confirmation" text, "scopes" text not null);

  create table "oauthConsent" ("id" text not null primary key, "clientId" text not null references "oauthClient" ("clientId") on delete cascade, "userId" text references "user" ("id") on delete cascade, "referenceId" text, "resources" text, "requestedUserInfoClaims" text, "scopes" text not null, "createdAt" date not null, "updatedAt" date not null);

  create table "oauthClientAssertion" ("id" text not null primary key, "expiresAt" date not null);

  create index "oauthClient_userId_idx" on "oauthClient" ("userId");

  create index "oauthClientResource_clientId_idx" on "oauthClientResource" ("clientId");

  create index "oauthClientResource_resourceId_idx" on "oauthClientResource" ("resourceId");

  create index "oauthRefreshToken_clientId_idx" on "oauthRefreshToken" ("clientId");

  create index "oauthRefreshToken_sessionId_idx" on "oauthRefreshToken" ("sessionId");

  create index "oauthRefreshToken_userId_idx" on "oauthRefreshToken" ("userId");

  create index "oauthRefreshToken_authorizationCodeId_idx" on "oauthRefreshToken" ("authorizationCodeId");

  create index "oauthAccessToken_clientId_idx" on "oauthAccessToken" ("clientId");

  create index "oauthAccessToken_sessionId_idx" on "oauthAccessToken" ("sessionId");

  create index "oauthAccessToken_userId_idx" on "oauthAccessToken" ("userId");

  create index "oauthAccessToken_authorizationCodeId_idx" on "oauthAccessToken" ("authorizationCodeId");

  create index "oauthAccessToken_refreshId_idx" on "oauthAccessToken" ("refreshId");

  create index "oauthConsent_clientId_idx" on "oauthConsent" ("clientId");

  create index "oauthConsent_userId_idx" on "oauthConsent" ("userId");

  create unique index "oauthClientResource_clientId_resourceId_uidx" on "oauthClientResource" ("clientId", "resourceId");
`;

/**
 * Runs fn in a write transaction (BEGIN IMMEDIATE); commits on success, rolls back on throw.
 * Foreign keys are re-enabled first: PRAGMAs are per connection, and a remote transaction may run
 * on a different connection than the one openDb configured. PRAGMA is a no-op inside a transaction,
 * so it has to come before BEGIN.
 */
export async function withTx<T>(db: Db, fn: (t: Transaction) => Promise<T>): Promise<T> {
  await db.execute('PRAGMA foreign_keys = ON');
  const t = await db.transaction('write');
  try {
    const result = await fn(t);
    await t.commit();
    return result;
  } catch (err) {
    await t.rollback().catch(() => undefined); // commit may already have ended the transaction
    throw err;
  } finally {
    t.close();
  }
}

/** Opens (and creates if needed) the database and applies pending migrations. */
export async function openDb(opts: OpenDbOptions = {}): Promise<Db> {
  const url = resolveDbUrl(opts);
  const authToken = opts.authToken ?? process.env.TURSO_AUTH_TOKEN;
  const file = localFilePath(url);
  // Local files only (Turso on Vercel). The ignore hint keeps Turbopack from tracing the whole project here.
  if (file) mkdirSync(dirname(resolve(/* turbopackIgnore: true */ file)), { recursive: true });

  // `timeout` sets the busy timeout on every pooled native connection; the PRAGMA below only reaches one.
  // traceClient is a no-op unless CERTIHELP_DB_DEBUG=1 (round-trip counting for local measurements).
  const db = traceClient(createClient({ url, authToken, intMode: 'number', ...(file ? { timeout: 5000 } : {}) }));
  try {
    await db.execute('PRAGMA foreign_keys = ON');
    if (file) {
      // Web app and MCP server share the file. Remote databases have no local WAL/busy handling.
      await db.execute('PRAGMA busy_timeout = 5000');
      await db.execute('PRAGMA journal_mode = WAL');
    }
    await migrate(db, opts.upToVersion);
  } catch (err) {
    db.close();
    throw err;
  }
  return db;
}

async function tableExists(db: Conn, name: string): Promise<boolean> {
  const r = await db.execute({ sql: "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", args: [name] });
  return r.rows.length > 0;
}

async function legacyUserVersion(db: Conn): Promise<number> {
  const r = await db.execute('PRAGMA user_version');
  return Number(r.rows[0]?.user_version ?? 0);
}

/**
 * Applies pending migrations. Safe to call repeatedly and from several processes at once:
 * each step re-checks `_migrations` inside its own write transaction.
 *
 * Databases created by the earlier built-in-SQLite version of this code tracked progress in `PRAGMA user_version`.
 * When `_migrations` does not exist yet and user_version > 0, those versions are recorded as applied.
 */
export async function migrate(db: Db, upToVersion: number = MIGRATIONS.length): Promise<void> {
  const hadTable = await tableExists(db, '_migrations');
  await db.execute(
    'CREATE TABLE IF NOT EXISTS _migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)',
  );
  if (!hadTable) {
    const legacy = Math.min(await legacyUserVersion(db), MIGRATIONS.length);
    if (legacy > 0) {
      await withTx(db, async (t) => {
        for (let v = 1; v <= legacy; v++) {
          await t.execute({
            sql: 'INSERT OR IGNORE INTO _migrations (version, applied_at) VALUES (?, ?)',
            args: [v, new Date().toISOString()],
          });
        }
      });
    }
  }

  const applied = new Set(
    (await db.execute('SELECT version FROM _migrations')).rows.map((r) => Number(r.version)),
  );
  for (let v = 1; v <= Math.min(upToVersion, MIGRATIONS.length); v++) {
    if (applied.has(v)) continue; // fast path: no write lock when nothing is pending
    await withTx(db, async (t) => {
      const done = await t.execute({ sql: 'SELECT 1 AS x FROM _migrations WHERE version = ?', args: [v] });
      if (done.rows.length > 0) return;
      const step = MIGRATIONS[v - 1];
      if (typeof step === 'string') await t.executeMultiple(step);
      else await step(t);
      await t.execute({
        sql: 'INSERT INTO _migrations (version, applied_at) VALUES (?, ?)',
        args: [v, new Date().toISOString()],
      });
    });
  }
}
