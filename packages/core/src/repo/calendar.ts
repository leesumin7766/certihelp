import { randomBytes } from 'node:crypto';
import { type Db } from '../db';
import { addDays } from '../date';
import { type IcsEvent, goalEvent, sessionEvents } from '../ics';
import { get, nowIso } from './util';
import { listGoals } from './goals';
import { listFavoriteCertIds } from './favorites';
import { listScheduledWithPredictions } from '../predict';

/** The user's feed token, or null when none was created yet. */
export async function getCalendarToken(db: Db, userId: string): Promise<string | null> {
  const r = await get<{ token: string }>(db, 'SELECT token FROM user_calendar_tokens WHERE user_id = ?', userId);
  return r?.token ?? null;
}

function newToken(): string {
  return randomBytes(24).toString('base64url');
}

/** Returns the user's feed token, creating one on first use. */
export async function ensureCalendarToken(db: Db, userId: string): Promise<string> {
  const existing = await getCalendarToken(db, userId);
  if (existing) return existing;
  const token = newToken();
  await db.execute({
    sql: 'INSERT OR IGNORE INTO user_calendar_tokens (user_id, token, created_at) VALUES (?, ?, ?)',
    args: [userId, token, nowIso()],
  });
  // A concurrent request may have inserted first; the stored value is the one to return.
  return (await getCalendarToken(db, userId)) ?? token;
}

/** Replaces the token. The old address stops working at once. */
export async function rotateCalendarToken(db: Db, userId: string): Promise<string> {
  const token = newToken();
  await db.execute({
    sql: `INSERT INTO user_calendar_tokens (user_id, token, created_at) VALUES (?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET token = excluded.token, created_at = excluded.created_at`,
    args: [userId, token, nowIso()],
  });
  return token;
}

/** The owner of a feed token, or null. Empty strings never match. */
export async function findUserIdByCalendarToken(db: Db, token: string): Promise<string | null> {
  if (!token) return null;
  const r = await get<{ user_id: string }>(db, 'SELECT user_id FROM user_calendar_tokens WHERE token = ?', token);
  return r?.user_id ?? null;
}

/**
 * Events of the personal feed: every goal's exam date, and every registration/exam/result date of the sessions of the
 * favorite certifications, predicted rounds included (marked "[예상]"). Sessions that ended more than a week ago are left out.
 */
export async function listCalendarFeedEvents(db: Db, userId: string, today: string): Promise<IcsEvent[]> {
  const cutoff = addDays(today, -7);
  const events: IcsEvent[] = [];
  for (const goal of await listGoals(db, userId, today)) {
    events.push(goalEvent({ ...goal, predicted: goal.predicted !== null }));
  }
  const favorites = new Set(await listFavoriteCertIds(db, userId));
  if (favorites.size > 0) {
    const sessions = (await listScheduledWithPredictions(db, today)).filter((s) => favorites.has(s.cert.id));
    for (const s of sessions) {
      if (s.examStart < cutoff) continue;
      events.push(...sessionEvents(s));
    }
  }
  return events;
}


/** One session with its certification, for the session .ics download. Null when the session does not exist. */
export async function getSessionForCalendar(
  db: Db,
  sessionId: number,
): Promise<{
  id: number;
  year: number;
  round: number;
  stage: 'written' | 'practical' | 'single';
  regStart: string | null;
  regEnd: string | null;
  examStart: string;
  resultDate: string | null;
  sourceUrl: string | null;
  cert: { name: string; officialUrl: string | null };
} | null> {
  const r = await get<{
    id: number;
    year: number;
    round: number;
    stage: 'written' | 'practical' | 'single';
    reg_start: string | null;
    reg_end: string | null;
    exam_start: string;
    result_date: string | null;
    source_url: string | null;
    c_name: string;
    c_official_url: string | null;
  }>(
    db,
    `SELECT s.id, s.year, s.round, s.stage, s.reg_start, s.reg_end, s.exam_start, s.result_date, s.source_url,
            c.name AS c_name, c.official_url AS c_official_url
       FROM exam_sessions s JOIN certifications c ON c.id = s.cert_id
      WHERE s.id = ? AND s.is_draft = 0`,
    sessionId,
  );
  if (!r) return null;
  return {
    id: r.id,
    year: r.year,
    round: r.round,
    stage: r.stage,
    regStart: r.reg_start,
    regEnd: r.reg_end,
    examStart: r.exam_start,
    resultDate: r.result_date,
    sourceUrl: r.source_url,
    cert: { name: r.c_name, officialUrl: r.c_official_url },
  };
}
