import { z } from 'zod';
import { type Db, withTx } from '../db';
import {
  type BankQuestion,
  type CreatedBy,
  type Question,
  type QuestionInput,
  type QuestionReport,
  type QuestionStatus,
  QUESTION_STATUSES,
  REPORT_REASONS,
  type ReportReason,
  validateQuestion,
} from '../schema';
import { type SeedSet, seedKey } from '../seed';
import { getQuestion, type QuestionRow, toQuestion } from './questions';
import { getUserRole } from './users';
import { all, batch, ConflictError, get, nowIso, PermissionError } from './util';

/**
 * The shared question bank (docs/UX-REVIEW-2026-12.md #1). Shared questions are rows of `questions` with scope 'shared',
 * no exam and a certification. Admin functions check the role here as well as in the route handlers (assertAdmin), so
 * the rule holds for every caller. Users read through getQuestion / listQuestions (published only) and report through
 * createReport.
 */

async function assertAdmin(db: Db, adminId: string): Promise<void> {
  if ((await getUserRole(db, adminId)) !== 'admin') throw new PermissionError('관리자만 사용할 수 있습니다.');
}

async function assertCertificate(db: Db, certId: number): Promise<void> {
  const r = await get(db, 'SELECT id FROM certifications WHERE id = ?', certId);
  if (!r) throw new Error('자격증을 찾을 수 없습니다.');
}

type BankRow = QuestionRow & { open_reports?: number };

function toBankQuestion(r: BankRow): BankQuestion {
  return { ...toQuestion(r), openReports: Number(r.open_reports ?? 0) };
}

/** Insert statement for one shared question (exam_id NULL). `reviewed` is set when the row is born published. */
function insertSharedSql(
  q: QuestionInput,
  certId: number,
  status: QuestionStatus,
  createdBy: CreatedBy,
  now: string,
  reviewedBy: string | null,
  seedKeyValue: string | null,
) {
  return {
    sql: `INSERT INTO questions
            (exam_id, subject, type, question, choices, answer, explanation, difficulty, source_ref, created_by, created_at,
             cert_id, scope, status, reviewed_by, reviewed_at, seed_key)
          VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'shared', ?, ?, ?, ?)
          RETURNING *`,
    args: [
      q.subject,
      q.type,
      q.question,
      JSON.stringify(q.choices),
      JSON.stringify(q.answer),
      q.explanation,
      q.difficulty,
      q.sourceRef ?? null,
      createdBy,
      now,
      certId,
      status,
      reviewedBy,
      reviewedBy ? now : null,
      seedKeyValue,
    ],
  };
}

/** Shared questions of a certification for the admin bank table, optionally filtered. Newest last (id order). */
export async function listSharedQuestions(
  db: Db,
  certId: number,
  opts: { status?: QuestionStatus; subject?: string; q?: string } = {},
): Promise<BankQuestion[]> {
  const where = ["q.scope = 'shared'", 'q.cert_id = ?'];
  const args: (string | number)[] = [certId];
  if (opts.status) {
    where.push('q.status = ?');
    args.push(opts.status);
  }
  if (opts.subject) {
    where.push('q.subject = ?');
    args.push(opts.subject);
  }
  const text = opts.q?.trim();
  if (text) {
    where.push('(instr(q.question, ?) > 0 OR instr(q.explanation, ?) > 0)');
    args.push(text, text);
  }
  const rows = await all<BankRow>(
    db,
    `SELECT q.*, (SELECT COUNT(*) FROM question_reports r WHERE r.question_id = q.id AND r.resolved_at IS NULL) AS open_reports
       FROM questions q
      WHERE ${where.join(' AND ')}
      ORDER BY q.id`,
    ...args,
  );
  return rows.map(toBankQuestion);
}

/** Count of shared questions per status for one certification (all statuses present, zero when none). */
export async function countSharedByStatus(db: Db, certId: number): Promise<Record<QuestionStatus, number>> {
  const rows = await all<{ status: string; n: number }>(
    db,
    "SELECT status, COUNT(*) AS n FROM questions WHERE scope = 'shared' AND cert_id = ? GROUP BY status",
    certId,
  );
  const out: Record<QuestionStatus, number> = { draft: 0, published: 0, hidden: 0 };
  for (const r of rows) out[r.status as QuestionStatus] = Number(r.n);
  return out;
}

/** Subjects that have at least one shared question of the certification (for the admin filter). */
export async function sharedSubjects(db: Db, certId: number): Promise<string[]> {
  return (
    await all<{ subject: string }>(
      db,
      "SELECT DISTINCT subject FROM questions WHERE scope = 'shared' AND cert_id = ? ORDER BY subject",
      certId,
    )
  ).map((r) => r.subject);
}

/**
 * Adds questions to a certification's bank. Every item is validated (validateQuestion); the valid ones are inserted in
 * one transaction. Default status is 'draft' (not visible to users until published).
 */
export async function createSharedQuestions(
  db: Db,
  adminId: string,
  certId: number,
  raws: unknown[],
  opts: { status?: QuestionStatus } = {},
): Promise<{ saved: Question[]; rejected: { index: number; error: string }[] }> {
  await assertAdmin(db, adminId);
  await assertCertificate(db, certId);
  const status = opts.status ?? 'draft';
  if (!(QUESTION_STATUSES as readonly string[]).includes(status)) throw new Error(`status 값이 올바르지 않습니다: ${status}`);
  const rejected: { index: number; error: string }[] = [];
  const valid: QuestionInput[] = [];
  raws.forEach((raw, index) => {
    const v = validateQuestion(raw);
    if (v.ok) valid.push(v.value);
    else rejected.push({ index, error: v.error });
  });
  if (valid.length === 0) return { saved: [], rejected };
  const now = nowIso();
  const reviewer = status === 'published' ? adminId : null;
  const results = await batch(
    db,
    valid.map((q) => insertSharedSql(q, certId, status, 'import', now, reviewer, null)),
  );
  return { saved: results.map((r) => toQuestion(r.rows[0] as unknown as QuestionRow)), rejected };
}

/**
 * Replaces the content of a shared question (the whole question is validated, like an import). The status is kept.
 * Null when the question is not a shared one. Throws the Korean rejection reason when the content is invalid.
 */
export async function updateSharedQuestion(db: Db, adminId: string, questionId: number, raw: unknown): Promise<Question | null> {
  await assertAdmin(db, adminId);
  const current = await get<QuestionRow>(db, "SELECT * FROM questions WHERE id = ? AND scope = 'shared'", questionId);
  if (!current) return null;
  const v = validateQuestion(raw);
  if (!v.ok) throw new Error(v.error);
  const q = v.value;
  const res = await db.execute({
    sql: `UPDATE questions
             SET subject = ?, type = ?, question = ?, choices = ?, answer = ?, explanation = ?, difficulty = ?, source_ref = ?
           WHERE id = ? AND scope = 'shared'
           RETURNING *`,
    args: [
      q.subject,
      q.type,
      q.question,
      JSON.stringify(q.choices),
      JSON.stringify(q.answer),
      q.explanation,
      q.difficulty,
      q.sourceRef ?? null,
      questionId,
    ],
  });
  return res.rows[0] ? toQuestion(res.rows[0] as unknown as QuestionRow) : null;
}

/**
 * Sets the status of shared questions. Publishing stamps the reviewer and the time (only when the question was not
 * published before). Returns how many rows changed. Personal questions are never touched.
 */
export async function setSharedQuestionStatus(
  db: Db,
  adminId: string,
  ids: number[],
  status: QuestionStatus,
): Promise<number> {
  await assertAdmin(db, adminId);
  if (!(QUESTION_STATUSES as readonly string[]).includes(status)) throw new Error(`status 값이 올바르지 않습니다: ${status}`);
  const unique = [...new Set(ids)].filter((n) => Number.isInteger(n) && n > 0);
  if (unique.length === 0) return 0;
  const now = nowIso();
  const res = await db.execute({
    sql: `UPDATE questions
             SET status = ?,
                 reviewed_by = CASE WHEN ? = 'published' AND status <> 'published' THEN ? ELSE reviewed_by END,
                 reviewed_at = CASE WHEN ? = 'published' AND status <> 'published' THEN ? ELSE reviewed_at END
           WHERE scope = 'shared' AND id IN (${unique.map(() => '?').join(', ')})`,
    args: [status, status, adminId, status, now, ...unique],
  });
  return Number(res.rowsAffected);
}

/**
 * Removes a shared question when no attempt uses it. When attempts reference it, the question is hidden instead (its
 * history must stay readable). Reports on a deleted question are removed with it.
 */
export async function deleteSharedQuestion(
  db: Db,
  adminId: string,
  questionId: number,
): Promise<'deleted' | 'hidden' | 'not-found'> {
  await assertAdmin(db, adminId);
  const row = await get<{ n: number }>(
    db,
    "SELECT (SELECT COUNT(*) FROM attempt_questions aq WHERE aq.question_id = q.id) AS n FROM questions q WHERE q.id = ? AND q.scope = 'shared'",
    questionId,
  );
  if (!row) return 'not-found';
  if (Number(row.n) > 0) {
    await db.execute({ sql: "UPDATE questions SET status = 'hidden' WHERE id = ? AND scope = 'shared'", args: [questionId] });
    return 'hidden';
  }
  await withTx(db, async (t) => {
    await t.execute({ sql: 'DELETE FROM question_reports WHERE question_id = ?', args: [questionId] });
    await t.execute({ sql: "DELETE FROM questions WHERE id = ? AND scope = 'shared'", args: [questionId] });
  });
  return 'deleted';
}

/**
 * Imports one seed set into the certification's bank as drafts. Idempotent: a question whose seed_key
 * (`cert:version:index`) is already in the bank is skipped. Invalid items are reported and not stored. Returns the counts.
 */
export async function importSeedSet(
  db: Db,
  adminId: string,
  set: Pick<SeedSet, 'cert' | 'version' | 'questions'>,
): Promise<{ inserted: number; skipped: number; rejected: { index: number; error: string }[]; total: number }> {
  await assertAdmin(db, adminId);
  const cert = await get<{ id: number }>(db, 'SELECT id FROM certifications WHERE slug = ?', set.cert);
  if (!cert) throw new Error(`자격증을 찾을 수 없습니다: ${set.cert}`);
  const keys = set.questions.map((_, i) => seedKey(set, i));
  const existing = new Set<string>();
  if (keys.length > 0) {
    const found = await all<{ seed_key: string }>(
      db,
      `SELECT seed_key FROM questions WHERE seed_key IN (${keys.map(() => '?').join(', ')})`,
      ...keys,
    );
    for (const r of found) existing.add(r.seed_key);
  }
  const rejected: { index: number; error: string }[] = [];
  const stmts: ReturnType<typeof insertSharedSql>[] = [];
  let skipped = 0;
  const now = nowIso();
  set.questions.forEach((raw, index) => {
    if (existing.has(keys[index])) {
      skipped++;
      return;
    }
    const v = validateQuestion(raw);
    if (!v.ok) {
      rejected.push({ index, error: v.error });
      return;
    }
    stmts.push(insertSharedSql(v.value, cert.id, 'draft', 'import', now, null, keys[index]));
  });
  if (stmts.length > 0) await batch(db, stmts);
  return { inserted: stmts.length, skipped, rejected, total: set.questions.length };
}

// ---- reports ----

export const ReportInput = z.object({
  reason: z.enum(REPORT_REASONS, { error: '신고 사유를 선택하세요.' }),
  comment: z
    .string()
    .trim()
    .max(500, '의견은 500자 이하로 입력하세요.')
    .nullish()
    .transform((v) => (v ? v : null)),
});
export type ReportInputValues = z.output<typeof ReportInput>;

/**
 * A user reports a shared question. Returns null when the user may not see the question (or it is not a shared one).
 * Throws ConflictError ('이미 신고했습니다.') when the user already has an open report on it. Owner-scoped by visibility.
 */
export async function createReport(
  db: Db,
  userId: string,
  questionId: number,
  input: unknown,
): Promise<{ id: number; questionId: number; reason: ReportReason; comment: string | null; createdAt: string } | null> {
  const parsed = ReportInput.safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join('; '));
  const question = await getQuestion(db, userId, questionId);
  if (!question || question.source !== 'shared') return null;
  const open = await get(
    db,
    'SELECT 1 AS x FROM question_reports WHERE question_id = ? AND user_id = ? AND resolved_at IS NULL',
    questionId,
    userId,
  );
  if (open) throw new ConflictError('이미 신고했습니다.');
  const now = nowIso();
  try {
    const res = await db.execute({
      sql: `INSERT INTO question_reports (question_id, user_id, reason, comment, created_at)
            VALUES (?, ?, ?, ?, ?) RETURNING id`,
      args: [questionId, userId, parsed.data.reason, parsed.data.comment, now],
    });
    return {
      id: Number((res.rows[0] as unknown as { id: number }).id),
      questionId,
      reason: parsed.data.reason,
      comment: parsed.data.comment,
      createdAt: now,
    };
  } catch (err) {
    // The partial unique index is the backstop for two requests at the same time.
    if (err instanceof Error && /UNIQUE/i.test(err.message)) throw new ConflictError('이미 신고했습니다.');
    throw err;
  }
}

interface ReportRow {
  id: number;
  question_id: number;
  reason: string;
  comment: string | null;
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
  open_on_q: number;
  subject: string;
  question: string;
  status: string;
  cert_id: number | null;
}

/** Reports for the admin 신고 list. Open reports by default; resolved ones with { open: false }. Admin only. */
export async function listReports(db: Db, adminId: string, opts: { open?: boolean } = {}): Promise<QuestionReport[]> {
  await assertAdmin(db, adminId);
  const open = opts.open ?? true;
  const rows = await all<ReportRow>(
    db,
    `SELECT r.id, r.question_id, r.reason, r.comment, r.created_at, r.resolved_at, r.resolved_by,
            (SELECT COUNT(*) FROM question_reports x WHERE x.question_id = r.question_id AND x.resolved_at IS NULL) AS open_on_q,
            q.subject, q.question, q.status, q.cert_id
       FROM question_reports r
       JOIN questions q ON q.id = r.question_id
      ${open ? 'WHERE r.resolved_at IS NULL' : 'WHERE r.resolved_at IS NOT NULL'}
      ORDER BY r.created_at DESC, r.id DESC`,
  );
  return rows.map((r) => ({
    id: r.id,
    questionId: r.question_id,
    reason: r.reason as ReportReason,
    comment: r.comment,
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
    resolvedBy: r.resolved_by,
    openReportsOnQuestion: Number(r.open_on_q),
    question: { id: r.question_id, subject: r.subject, question: r.question, status: r.status as QuestionStatus, certId: r.cert_id },
  }));
}

/** Marks a report resolved. 'already-resolved' when it was resolved before, 'not-found' when it does not exist. Admin only. */
export async function resolveReport(db: Db, adminId: string, reportId: number): Promise<'resolved' | 'already-resolved' | 'not-found'> {
  await assertAdmin(db, adminId);
  const res = await db.execute({
    sql: 'UPDATE question_reports SET resolved_at = ?, resolved_by = ? WHERE id = ? AND resolved_at IS NULL',
    args: [nowIso(), adminId, reportId],
  });
  if (Number(res.rowsAffected) > 0) return 'resolved';
  const exists = await get(db, 'SELECT 1 AS x FROM question_reports WHERE id = ?', reportId);
  return exists ? 'already-resolved' : 'not-found';
}
