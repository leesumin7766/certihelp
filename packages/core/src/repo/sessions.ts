import { type Db } from '../db';
import { registrationStatus } from '../status';
import {
  type CertSource,
  type ExamSession,
  ExamSessionInput,
  type RegStatus,
  type RegWindow,
  type ScheduledSession,
  type SessionStage,
} from '../schema';
import { addDays, shiftOneYear } from '../date';
import { QNET_SOURCE_URL } from '../qnet';
import { all, get, parseOrThrow } from './util';

interface SessionRow {
  id: number;
  cert_id: number;
  year: number;
  round: number;
  stage: string;
  reg_start: string | null;
  reg_end: string | null;
  exam_start: string;
  exam_end: string | null;
  result_date: string | null;
  source: string;
  source_url: string | null;
  checked_at: string | null;
  extra_reg_windows: string | null;
  is_draft: number;
}

/** Sessions stay on the schedule pages for this many days after the exam's last day. */
const SHOW_AFTER_END_DAYS = 30;

function toSession(r: SessionRow): ExamSession {
  return {
    id: r.id,
    certId: r.cert_id,
    year: r.year,
    round: r.round,
    stage: r.stage as SessionStage,
    regStart: r.reg_start,
    regEnd: r.reg_end,
    examStart: r.exam_start,
    examEnd: r.exam_end,
    resultDate: r.result_date,
    source: r.source as CertSource,
    sourceUrl: r.source_url,
    checkedAt: r.checked_at,
    extraRegWindows: parseExtraWindows(r.extra_reg_windows),
    isDraft: r.is_draft === 1,
  };
}

/** A stored session as the schedule pages get it: its key is its id, it is never predicted. */
function toScheduledRow(r: ScheduledRow, today: string): ScheduledSession {
  const session = toSession(r);
  return {
    ...session,
    cert: {
      id: r.cert_id,
      slug: r.c_slug,
      name: r.c_name,
      category: r.c_category,
      organizer: r.c_organizer,
      officialUrl: r.c_official_url,
    },
    regStatus: registrationStatus(session, today),
    key: String(session.id),
    predicted: false,
    basedOn: null,
  };
}

/** Stored as JSON text by the sync (migration v8 qnet step). Anything unreadable reads as no windows. */
function parseExtraWindows(raw: string | null): RegWindow[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v)
      ? v.filter((w): w is RegWindow => typeof w?.start === 'string' && typeof w?.end === 'string')
      : [];
  } catch {
    return [];
  }
}

const UNIQUE_MESSAGE = '같은 연도·회차·단계의 일정이 이미 있습니다';

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/i.test(err.message);
}

async function certExists(db: Db, certId: number): Promise<void> {
  const r = await get(db, 'SELECT 1 AS x FROM certifications WHERE id = ?', certId);
  if (!r) throw new Error('자격증을 찾을 수 없습니다');
}

/**
 * Admin: adds a session to a certification. checked_at is set to `today` (the Seoul date of the save).
 * Throws a Korean message when the input is invalid or the year/round/stage is already taken.
 */
export async function createExamSession(db: Db, certId: number, input: unknown, today: string): Promise<ExamSession> {
  await certExists(db, certId);
  const v = parseOrThrow(ExamSessionInput, input);
  try {
    const res = await db.execute({
      sql: `INSERT INTO exam_sessions
              (cert_id, year, round, stage, reg_start, reg_end, exam_start, exam_end, result_date, source, source_url, checked_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            RETURNING *`,
      args: [
        certId,
        v.year,
        v.round,
        v.stage,
        v.regStart,
        v.regEnd,
        v.examStart,
        v.examEnd,
        v.resultDate,
        v.source,
        v.sourceUrl,
        today,
      ],
    });
    return toSession(res.rows[0] as unknown as SessionRow);
  } catch (err) {
    if (isUniqueViolation(err)) throw new Error(UNIQUE_MESSAGE);
    throw err;
  }
}

/**
 * Admin: updates a session (checked_at becomes `today`). Saving also publishes a draft (is_draft = 0): the admin has
 * checked the official announcement by then. Null when the id does not exist.
 */
export async function updateExamSession(db: Db, id: number, input: unknown, today: string): Promise<ExamSession | null> {
  const v = parseOrThrow(ExamSessionInput, input);
  try {
    const res = await db.execute({
      sql: `UPDATE exam_sessions SET year = ?, round = ?, stage = ?, reg_start = ?, reg_end = ?, exam_start = ?,
              exam_end = ?, result_date = ?, source = ?, source_url = ?, checked_at = ?, is_draft = 0
            WHERE id = ? RETURNING *`,
      args: [
        v.year,
        v.round,
        v.stage,
        v.regStart,
        v.regEnd,
        v.examStart,
        v.examEnd,
        v.resultDate,
        v.source,
        v.sourceUrl,
        today,
        id,
      ],
    });
    return res.rows[0] ? toSession(res.rows[0] as unknown as SessionRow) : null;
  } catch (err) {
    if (isUniqueViolation(err)) throw new Error(UNIQUE_MESSAGE);
    throw err;
  }
}

/**
 * Admin: copies last year's rounds of one certification into drafts for `year` (the yearly "작년 회차로 초안 만들기").
 * Every stored, non-draft round of year-1 gets a row in `year` with its dates moved one year on (shiftOneYear), source 'manual',
 * source_url = the certification's official page, checked_at NULL and is_draft = 1. Rounds that already exist in `year`
 * (drafts included) are skipped, never overwritten. Drafts are invisible to users until saved (updateExamSession).
 */
export async function copyYearAsDrafts(
  db: Db,
  certId: number,
  year: number,
): Promise<{ created: number; skipped: number; sessions: ExamSession[] }> {
  const cert = await get<{ official_url: string | null; source: string }>(
    db,
    'SELECT official_url, source FROM certifications WHERE id = ?',
    certId,
  );
  if (!cert) throw new Error('자격증을 찾을 수 없습니다');
  if (year < 2001 || year > 2100) throw new Error('연도는 2001 이상이어야 합니다');
  const basis = await all<SessionRow>(
    db,
    'SELECT * FROM exam_sessions WHERE cert_id = ? AND year = ? AND is_draft = 0 ORDER BY exam_start, id',
    certId,
    year - 1,
  );
  const existing = new Set(
    (await all<{ round: number; stage: string }>(db, 'SELECT round, stage FROM exam_sessions WHERE cert_id = ? AND year = ?', certId, year)).map(
      (r) => `${r.round}|${r.stage}`,
    ),
  );
  const sourceUrl = cert.source === 'qnet' ? QNET_SOURCE_URL : cert.official_url;
  const sessions: ExamSession[] = [];
  let skipped = 0;
  for (const b of basis) {
    if (existing.has(`${b.round}|${b.stage}`)) {
      skipped++;
      continue;
    }
    const at = (d: string | null) => (d ? shiftOneYear(d) : null);
    const res = await db.execute({
      sql: `INSERT INTO exam_sessions
              (cert_id, year, round, stage, reg_start, reg_end, exam_start, exam_end, result_date, source, source_url, checked_at, is_draft)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, NULL, 1)
            RETURNING *`,
      args: [
        certId,
        year,
        b.round,
        b.stage,
        at(b.reg_start),
        at(b.reg_end),
        shiftOneYear(b.exam_start),
        at(b.exam_end),
        at(b.result_date),
        sourceUrl,
      ],
    });
    sessions.push(toSession(res.rows[0] as unknown as SessionRow));
  }
  return { created: sessions.length, skipped, sessions };
}

export async function deleteExamSession(db: Db, id: number): Promise<boolean> {
  const res = await db.execute({ sql: 'DELETE FROM exam_sessions WHERE id = ?', args: [id] });
  return Number(res.rowsAffected) > 0;
}

export async function getExamSession(db: Db, id: number): Promise<ExamSession | null> {
  const r = await get<SessionRow>(db, 'SELECT * FROM exam_sessions WHERE id = ?', id);
  return r ? toSession(r) : null;
}

/** Every session of one certification, earliest exam first (admin list). */
export async function listSessionsForCert(db: Db, certId: number): Promise<ExamSession[]> {
  return (await all<SessionRow>(db, 'SELECT * FROM exam_sessions WHERE cert_id = ? ORDER BY exam_start, id', certId)).map(
    toSession,
  );
}

export interface ScheduleFilters {
  certSlug?: string;
  category?: string;
  regStatus?: RegStatus;
}

interface ScheduledRow extends SessionRow {
  c_slug: string;
  c_name: string;
  c_category: string;
  c_organizer: string | null;
  c_official_url: string | null;
}

/**
 * Sessions with their certification and computed registration status, for the schedule pages.
 * Includes sessions that ended within the last SHOW_AFTER_END_DAYS days (so "시험 종료" is visible), earliest first.
 */
export async function listScheduled(db: Db, today: string, filters: ScheduleFilters = {}): Promise<ScheduledSession[]> {
  const rows = await all<ScheduledRow>(
    db,
    `SELECT s.*, c.slug AS c_slug, c.name AS c_name, c.category AS c_category, c.organizer AS c_organizer,
            c.official_url AS c_official_url
       FROM exam_sessions s JOIN certifications c ON c.id = s.cert_id
      WHERE COALESCE(s.exam_end, s.exam_start) >= ? AND s.is_draft = 0
      ORDER BY s.exam_start, s.id`,
    addDays(today, -SHOW_AFTER_END_DAYS),
  );
  return rows
    .map((r) => toScheduledRow(r, today))
    .filter((s) => (!filters.certSlug || s.cert.slug === filters.certSlug))
    .filter((s) => (!filters.category || s.cert.category === filters.category))
    .filter((s) => (!filters.regStatus || s.regStatus === filters.regStatus));
}

/**
 * Sessions with any date (registration, exam or result) inside [from, to], for a month calendar. Unlike
 * listScheduled it keeps past sessions, so earlier months still show what happened. Status is computed for `today`.
 */
export async function listSessionsInRange(db: Db, today: string, from: string, to: string): Promise<ScheduledSession[]> {
  const rows = await all<ScheduledRow>(
    db,
    `SELECT s.*, c.slug AS c_slug, c.name AS c_name, c.category AS c_category, c.organizer AS c_organizer,
            c.official_url AS c_official_url
       FROM exam_sessions s JOIN certifications c ON c.id = s.cert_id
      WHERE s.is_draft = 0
        AND COALESCE(s.reg_start, s.exam_start) <= ?
        AND MAX(s.exam_start, COALESCE(s.exam_end, ''), COALESCE(s.reg_end, ''), COALESCE(s.result_date, '')) >= ?
      ORDER BY s.exam_start, s.id`,
    to,
    from,
  );
  return rows.map((r) => toScheduledRow(r, today));
}

/**
 * Rounds whose exam is over (any year), newest first, for the "지난 일정" section. Filters as in listScheduled.
 * Predicted rounds are never past, and drafts are left out.
 */
export async function listPastSessions(db: Db, today: string, filters: ScheduleFilters = {}): Promise<ScheduledSession[]> {
  const rows = await all<ScheduledRow>(
    db,
    `SELECT s.*, c.slug AS c_slug, c.name AS c_name, c.category AS c_category, c.organizer AS c_organizer,
            c.official_url AS c_official_url
       FROM exam_sessions s JOIN certifications c ON c.id = s.cert_id
      WHERE s.is_draft = 0 AND COALESCE(s.exam_end, s.exam_start) < ?
      ORDER BY s.exam_start DESC, s.id DESC`,
    today,
  );
  return rows
    .map((r) => toScheduledRow(r, today))
    .filter((s) => (!filters.certSlug || s.cert.slug === filters.certSlug))
    .filter((s) => (!filters.category || s.cert.category === filters.category));
}

/** 지금 접수 중: registration open today, closing soonest first. */
export async function listOpenForRegistration(db: Db, today: string): Promise<ScheduledSession[]> {
  const open = await listScheduled(db, today, { regStatus: 'open' });
  return open.sort((a, b) => (a.regEnd ?? '').localeCompare(b.regEnd ?? '') || a.examStart.localeCompare(b.examStart));
}

/** 곧 접수 시작: registration starts within `days` days (after today), soonest first. */
export async function listUpcomingRegistration(db: Db, today: string, days = 30): Promise<ScheduledSession[]> {
  const limit = addDays(today, days);
  const soon = await listScheduled(db, today, { regStatus: 'upcoming' });
  return soon
    .filter((s) => (s.regStart ?? '') <= limit)
    .sort((a, b) => (a.regStart ?? '').localeCompare(b.regStart ?? '') || a.examStart.localeCompare(b.examStart));
}

/** Sessions whose exam has not ended yet (for a certification page), earliest first. */
export async function listUpcoming(
  db: Db,
  today: string,
  filters: Omit<ScheduleFilters, 'regStatus'> = {},
): Promise<ScheduledSession[]> {
  return (await listScheduled(db, today, filters)).filter((s) => s.regStatus !== 'ended');
}

/** Admin: every session with its certification's name and slug, newest exam first. */
export async function listAllExamSessions(
  db: Db,
): Promise<(ExamSession & { certName: string; certSlug: string })[]> {
  const rows = await all<SessionRow & { c_name: string; c_slug: string }>(
    db,
    `SELECT s.*, c.name AS c_name, c.slug AS c_slug
       FROM exam_sessions s JOIN certifications c ON c.id = s.cert_id
      ORDER BY s.exam_start DESC, s.id DESC`,
  );
  return rows.map((r) => ({ ...toSession(r), certName: r.c_name, certSlug: r.c_slug }));
}
