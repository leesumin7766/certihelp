// Official schedule sync (docs/DESIGN-dashboard.md sections 4 and 7, step D2). Pulls the Q-Net 국가기술자격 schedule for
// this year and next, and writes it into exam_sessions with source 'qnet'. Rules:
// - rows with source 'manual' are never changed;
// - nothing is deleted: rows that the feed no longer reports are counted as `missing` and logged;
// - all writes happen in one transaction, so a failure leaves the sessions as they were;
// - every run is recorded in sync_runs (ok = 1 or 0, with the error message).
import { type Db, type Conn, withTx } from '../db';
import { type RegWindow } from '../schema';
import { all, get, nowIso } from './util';
import { linkPredictedGoals } from './goals';
import {
  QNET_SOURCE_URL,
  type QnetRawItem,
  type QnetSessionValue,
  mapToSessions,
  mergeQnetDuplicates,
  parseQnetItem,
} from '../qnet';

export { QNET_SOURCE_URL } from '../qnet';
export const SYNC_SOURCE = 'qnet';
const PAGE_SIZE = 50;
const MAX_PAGES = 20;

export interface QnetPage {
  items: QnetRawItem[];
  totalCount: number;
}

/** Fetches one page of one year. The web app injects the HTTP version; tests inject fakes. */
export type FetchQnetPage = (args: { implYy: number; pageNo: number; numOfRows: number }) => Promise<QnetPage>;

export interface SyncOptions {
  fetchPage: FetchQnetPage;
  /** The Seoul date of the run (YYYY-MM-DD). Sets checked_at and decides the years: this year and next. */
  today: string;
}

export interface SyncSummary {
  ok: boolean;
  runId: number;
  years: number[];
  /** Items returned by the feed for all years. */
  fetched: number;
  /** Items that describe a 국가기술자격 round with a readable exam date. */
  parsed: number;
  /** Rows that map to a certification's regular round (before the manual-row check). */
  mapped: number;
  inserted: number;
  updated: number;
  unchanged: number;
  skippedManual: number;
  /** Synced rows of these years that the feed no longer reports. They are kept, not deleted. */
  missing: number;
  /** Regular-round stages left out because the feed lists different exam dates for the same round (see qnet.ts). */
  conflicts: number;
  startedAt: string;
  finishedAt: string;
  error?: string;
}

interface ExistingRow {
  id: number;
  cert_id: number;
  year: number;
  round: number;
  stage: string;
  source: string;
  reg_start: string | null;
  reg_end: string | null;
  exam_start: string;
  exam_end: string | null;
  result_date: string | null;
  source_url: string | null;
  extra_reg_windows: string | null;
  is_draft: number;
}

export interface SyncRunRow {
  id: number;
  source: string;
  started_at: string;
  finished_at: string | null;
  ok: number | null;
  inserted: number;
  updated: number;
  error: string | null;
}

/** Years covered by a run: the Seoul year of `today` and the year after it. */
export function syncYears(today: string): number[] {
  const y = Number(today.slice(0, 4));
  return [y, y + 1];
}

/** Pages through one year until every item is read (or the feed returns an empty page). */
async function fetchYear(fetchPage: FetchQnetPage, year: number): Promise<QnetRawItem[]> {
  const items: QnetRawItem[] = [];
  for (let pageNo = 1; pageNo <= MAX_PAGES; pageNo++) {
    const page = await fetchPage({ implYy: year, pageNo, numOfRows: PAGE_SIZE });
    items.push(...page.items);
    if (page.items.length === 0 || items.length >= page.totalCount) break;
  }
  return items;
}

function keyOf(v: { certId?: number; cert_id?: number; year: number; round: number; stage: string }): string {
  const cert = v.certId ?? v.cert_id;
  return `${cert}|${v.year}|${v.round}|${v.stage}`;
}

function extraJson(windows: RegWindow[]): string | null {
  return windows.length > 0 ? JSON.stringify(windows) : null;
}

function differs(row: ExistingRow, v: QnetSessionValue): boolean {
  return (
    row.reg_start !== v.regStart ||
    row.reg_end !== v.regEnd ||
    row.exam_start !== v.examStart ||
    row.exam_end !== v.examEnd ||
    row.result_date !== v.resultDate ||
    row.source_url !== QNET_SOURCE_URL ||
    row.extra_reg_windows !== extraJson(v.extraRegWindows)
  );
}

/** Certifications the feed can fill: source 'qnet' with a grade key, keyed by that key. */
async function qnetCertsByCode(conn: Conn): Promise<Map<string, number>> {
  const rows = await all<{ id: number; source_code: string }>(
    conn,
    "SELECT id, source_code FROM certifications WHERE source = 'qnet' AND source_code IS NOT NULL",
  );
  return new Map(rows.map((r) => [r.source_code, r.id]));
}

/**
 * Writes the mapped sessions and returns the counts. Runs inside the caller's transaction.
 * Manual rows keep their values; the sync only touches rows whose source is 'qnet'.
 */
async function applySessions(
  t: Conn,
  values: QnetSessionValue[],
  years: number[],
  today: string,
): Promise<Pick<SyncSummary, 'inserted' | 'updated' | 'unchanged' | 'skippedManual' | 'missing'>> {
  const ph = years.map(() => '?').join(',');
  const existing = await all<ExistingRow>(t, `SELECT * FROM exam_sessions WHERE year IN (${ph})`, ...years);
  const byKey = new Map(existing.map((r) => [keyOf(r), r]));
  const seen = new Set<string>();
  const counts = { inserted: 0, updated: 0, unchanged: 0, skippedManual: 0, missing: 0 };

  for (const v of values) {
    const key = keyOf(v);
    seen.add(key);
    const row = byKey.get(key);
    // A manual row is kept as entered. A draft (admin copy of last year) is not a decision yet: the official row replaces it.
    if (row && row.source === 'manual' && row.is_draft === 0) {
      counts.skippedManual++;
      continue;
    }
    if (row) {
      const changed = differs(row, v) || row.is_draft === 1 || row.source !== 'qnet';
      await t.execute({
        sql: `UPDATE exam_sessions SET reg_start = ?, reg_end = ?, exam_start = ?, exam_end = ?, result_date = ?,
                source_url = ?, extra_reg_windows = ?, checked_at = ?, source = 'qnet', is_draft = 0
              WHERE id = ?`,
        args: [v.regStart, v.regEnd, v.examStart, v.examEnd, v.resultDate, QNET_SOURCE_URL, extraJson(v.extraRegWindows), today, row.id],
      });
      if (changed) counts.updated++;
      else counts.unchanged++;
      continue;
    }
    await t.execute({
      sql: `INSERT INTO exam_sessions
              (cert_id, year, round, stage, reg_start, reg_end, exam_start, exam_end, result_date, source, source_url,
               checked_at, extra_reg_windows)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'qnet', ?, ?, ?)`,
      args: [
        v.certId,
        v.year,
        v.round,
        v.stage,
        v.regStart,
        v.regEnd,
        v.examStart,
        v.examEnd,
        v.resultDate,
        QNET_SOURCE_URL,
        today,
        extraJson(v.extraRegWindows),
      ],
    });
    counts.inserted++;
  }

  // Synced rows of these years that the feed did not report this time. Kept, and logged.
  const missing = existing.filter((r) => r.source === 'qnet' && !seen.has(keyOf(r)));
  counts.missing = missing.length;
  for (const r of missing) {
    console.warn(
      `[qnet-sync] 큐넷 목록에 없는 일정(유지됨): cert_id=${r.cert_id} ${r.year}년 ${r.round}회 ${r.stage} (exam_sessions.id=${r.id})`,
    );
  }
  return counts;
}

/**
 * Runs one sync. Never throws for feed or data problems: the result has ok=false and the error message, and the sync_runs
 * row says the same. Only a failure to reach the database itself escapes.
 */
export async function syncQnetSchedules(db: Db, opts: SyncOptions): Promise<SyncSummary> {
  const startedAt = nowIso();
  const years = syncYears(opts.today);
  const run = await db.execute({
    sql: 'INSERT INTO sync_runs (source, started_at) VALUES (?, ?) RETURNING id',
    args: [SYNC_SOURCE, startedAt],
  });
  const runId = Number(run.rows[0].id);

  const base = {
    runId,
    years,
    fetched: 0,
    parsed: 0,
    mapped: 0,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    skippedManual: 0,
    missing: 0,
    conflicts: 0,
    startedAt,
  };
  try {
    const items: QnetRawItem[] = [];
    for (const year of years) items.push(...(await fetchYear(opts.fetchPage, year)));
    if (items.length === 0) throw new Error('큐넷 응답에 일정이 없습니다.');

    const parsed = items.map((it) => parseQnetItem(it)).filter((p): p is NonNullable<typeof p> => p !== null);
    const merged = mergeQnetDuplicates(parsed);
    const conflicts = merged.filter((r) => r.regular).flatMap((r) =>
      r.conflicts.map((c) => ({ grade: r.grade, year: r.year, round: r.round, ...c })),
    );
    for (const c of conflicts) {
      console.warn(
        `[qnet-sync] 같은 회차에 시험 시작일이 다른 일정이 있어 제외함: ${c.grade} ${c.year}년 ${c.round}회 ${c.stage} (${c.examStarts.join(', ')})`,
      );
    }

    const counts = await withTx(db, async (t) => {
      const values = mapToSessions(merged, await qnetCertsByCode(t));
      const c = await applySessions(t, values, years, opts.today);
      return { ...c, mapped: values.length, conflicts: conflicts.length };
    });

    // Goals that wait for a predicted round may now have their official round.
    await linkPredictedGoals(db);

    const finishedAt = nowIso();
    await db.execute({
      sql: 'UPDATE sync_runs SET finished_at = ?, ok = 1, inserted = ?, updated = ?, error = NULL WHERE id = ?',
      args: [finishedAt, counts.inserted, counts.updated, runId],
    });
    return { ...base, ...counts, ok: true, fetched: items.length, parsed: parsed.length, finishedAt };
  } catch (err) {
    const finishedAt = nowIso();
    const message = err instanceof Error ? err.message : String(err);
    await db.execute({
      sql: 'UPDATE sync_runs SET finished_at = ?, ok = 0, error = ? WHERE id = ?',
      args: [finishedAt, message.slice(0, 500), runId],
    });
    return { ...base, ok: false, error: message, finishedAt };
  }
}

/** The most recent run of a source (admin panel and status display). Null when none has run. */
export async function latestSyncRun(db: Conn, source: string = SYNC_SOURCE): Promise<SyncRunRow | null> {
  const r = await get<SyncRunRow>(
    db,
    'SELECT id, source, started_at, finished_at, ok, inserted, updated, error FROM sync_runs WHERE source = ? ORDER BY id DESC LIMIT 1',
    source,
  );
  return r ?? null;
}
