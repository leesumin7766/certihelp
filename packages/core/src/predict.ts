// Predicted exam rounds (docs/UX-REVIEW-2026-12.md #2 and #5). When the official round of next year is not
// published yet, the schedule shows last year's round moved to this year. Predictions are computed on every read and
// never stored, so they cannot go stale: the moment a real (non-draft) session exists for the same certification, round
// and stage, the prediction disappears, and goals waiting for it are linked (goals.ts linkPredictedGoals).
import { type Db } from './db';
import { addDays, shiftOneYear } from './date';
import { registrationStatus } from './status';
import { QNET_SOURCE_URL } from './qnet';
import { type CertSource, type ScheduledSession, type SessionStage } from './schema';
import { all } from './repo/util';
import { listScheduled, listSessionsInRange, type ScheduleFilters } from './repo/sessions';

/** Predicted rounds are shown for exams up to this many days ahead. */
export const PREDICTION_HORIZON_DAYS = 400;
/** A predicted exam that ended more than this many days ago is not shown (same window as the schedule lists). */
export const PREDICTION_KEEP_DAYS = 30;
export { sameDateInYear, shiftOneYear } from './date';

const shiftOptional = (date: string | null): string | null => (date ? shiftOneYear(date) : null);

/** `pred:<certId>:<year>:<round>:<stage>`. Cannot collide with a stored session, whose key is its numeric id. */
export function predictedKey(certId: number, year: number, round: number, stage: SessionStage): string {
  return `pred:${certId}:${year}:${round}:${stage}`;
}

export interface PredictedKeyParts {
  certId: number;
  year: number;
  round: number;
  stage: SessionStage;
}

export function parsePredictedKey(key: string): PredictedKeyParts | null {
  const m = /^pred:(\d+):(\d{4}):(\d+):(written|practical|single)$/.exec(key);
  if (!m) return null;
  return { certId: Number(m[1]), year: Number(m[2]), round: Number(m[3]), stage: m[4] as SessionStage };
}

export function isPredictedKey(key: string): boolean {
  return key.startsWith('pred:');
}

interface BasisRow {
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
}

interface CertRow {
  id: number;
  slug: string;
  name: string;
  category: string;
  organizer: string | null;
  official_url: string | null;
  source: string;
}

/**
 * Predicted rounds for this year, next year and the year after (only those within the horizon). For every (certification,
 * round, stage) of last year's stored, non-draft sessions with no stored, non-draft session in the target year, the
 * target-year round is predicted by moving its dates one year on (shiftOneYear). Rounds that ended more than 30 days ago are left out.
 * A prediction is never based on another prediction.
 */
export async function predictSessions(
  db: Db,
  today: string,
  opts: { horizonDays?: number } = {},
): Promise<ScheduledSession[]> {
  const horizonEnd = addDays(today, opts.horizonDays ?? PREDICTION_HORIZON_DAYS);
  const keepFrom = addDays(today, -PREDICTION_KEEP_DAYS);
  const thisYear = Number(today.slice(0, 4));
  // Basis rounds and certifications are independent reads: one round-trip wave.
  const [rows, certRows] = await Promise.all([
    all<BasisRow>(
      db,
      `SELECT id, cert_id, year, round, stage, reg_start, reg_end, exam_start, exam_end, result_date
         FROM exam_sessions WHERE is_draft = 0 AND year BETWEEN ? AND ?`,
      thisYear - 1,
      thisYear + 2,
    ),
    all<CertRow>(db, 'SELECT id, slug, name, category, organizer, official_url, source FROM certifications'),
  ]);
  if (rows.length === 0) return [];
  const certs = new Map(certRows.map((c) => [c.id, c]));
  const stored = new Set(rows.map((r) => `${r.cert_id}|${r.year}|${r.round}|${r.stage}`));

  const out: Omit<ScheduledSession, 'id'>[] = [];
  for (const b of rows) {
    const target = b.year + 1;
    if (target < thisYear || target > thisYear + 2) continue;
    if (stored.has(`${b.cert_id}|${target}|${b.round}|${b.stage}`)) continue;
    const cert = certs.get(b.cert_id);
    if (!cert) continue;
    const examStart = shiftOneYear(b.exam_start);
    if (examStart > horizonEnd || examStart < keepFrom) continue;
    const dates = {
      regStart: shiftOptional(b.reg_start),
      regEnd: shiftOptional(b.reg_end),
      examStart,
      examEnd: shiftOptional(b.exam_end),
      resultDate: shiftOptional(b.result_date),
    };
    const stage = b.stage as SessionStage;
    const certRef = {
      id: cert.id,
      slug: cert.slug,
      name: cert.name,
      category: cert.category,
      organizer: cert.organizer,
      officialUrl: cert.official_url,
    };
    out.push({
      certId: cert.id,
      year: target,
      round: b.round,
      stage,
      ...dates,
      source: 'manual' as CertSource,
      sourceUrl: cert.source === 'qnet' ? QNET_SOURCE_URL : cert.official_url,
      checkedAt: null,
      extraRegWindows: [],
      isDraft: false,
      cert: certRef,
      regStatus: registrationStatus(dates, today),
      key: predictedKey(cert.id, target, b.round, stage),
      predicted: true,
      basedOn: { year: b.year, sessionId: b.id },
    });
  }
  out.sort((a, b) => a.examStart.localeCompare(b.examStart) || a.key.localeCompare(b.key));
  return out.map((s, i) => ({ ...s, id: -(i + 1) }));
}

/** Filters that apply to predicted rounds too (certification, category, registration status). */
function matchesFilters(s: ScheduledSession, filters: ScheduleFilters): boolean {
  if (filters.certSlug && s.cert.slug !== filters.certSlug) return false;
  if (filters.category && s.cert.category !== filters.category) return false;
  if (filters.regStatus && s.regStatus !== filters.regStatus) return false;
  return true;
}

/**
 * Stored sessions and predicted ones together, sorted by exam date. A stored session always wins: a prediction for the
 * same certification, year, round and stage is dropped (predictSessions already skips those; this keeps it true for any input).
 */
export function mergeSessions(stored: ScheduledSession[], predicted: ScheduledSession[]): ScheduledSession[] {
  const taken = new Set(stored.map((s) => `${s.cert.id}|${s.year}|${s.round}|${s.stage}`));
  const extra = predicted.filter((p) => !taken.has(`${p.cert.id}|${p.year}|${p.round}|${p.stage}`));
  return [...stored, ...extra].sort(
    (a, b) =>
      a.examStart.localeCompare(b.examStart) ||
      Number(a.predicted) - Number(b.predicted) ||
      a.cert.name.localeCompare(b.cert.name) ||
      a.id - b.id,
  );
}

/** listScheduled with predicted rounds merged in (the schedule list, home, certification page). */
export async function listScheduledWithPredictions(
  db: Db,
  today: string,
  filters: ScheduleFilters = {},
  opts: { includePredicted?: boolean } = {},
): Promise<ScheduledSession[]> {
  if (opts.includePredicted === false) return listScheduled(db, today, filters);
  const [stored, predicted] = await Promise.all([listScheduled(db, today, filters), predictSessions(db, today)]);
  return mergeSessions(stored, predicted.filter((p) => matchesFilters(p, filters)));
}

/** listSessionsInRange with predicted rounds merged in (the month calendar). */
export async function listSessionsInRangeWithPredictions(
  db: Db,
  today: string,
  from: string,
  to: string,
): Promise<ScheduledSession[]> {
  const [stored, predicted] = await Promise.all([listSessionsInRange(db, today, from, to), predictSessions(db, today)]);
  return mergeSessions(
    stored,
    predicted.filter((p) => {
      const lastDay = [p.examStart, p.examEnd ?? '', p.regEnd ?? '', p.resultDate ?? ''].reduce((a, b) => (a > b ? a : b));
      const firstDay = p.regStart ?? p.examStart;
      return firstDay <= to && lastDay >= from;
    }),
  );
}

/** One predicted round by its key, or null when it is not (or no longer) predicted. */
export async function findPredictedSession(db: Db, today: string, key: string): Promise<ScheduledSession | null> {
  return (await predictSessions(db, today)).find((p) => p.key === key) ?? null;
}

