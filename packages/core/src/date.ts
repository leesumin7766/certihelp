// Calendar-date helpers. All "today" comparisons in the app use the Seoul calendar date (Asia/Seoul, UTC+9, no DST),
// not the UTC date: near midnight UTC the two differ by one day.

const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date in Seoul as YYYY-MM-DD. Pass `now` in tests. */
export function todayInSeoul(now: Date = new Date()): string {
  return new Date(now.getTime() + SEOUL_OFFSET_MS).toISOString().slice(0, 10);
}

/** The Seoul calendar date of an instant (for timestamps such as attempt_answers.answered_at). */
export function seoulDateOf(instant: string | Date): string {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  return new Date(d.getTime() + SEOUL_OFFSET_MS).toISOString().slice(0, 10);
}

/** Shifts a YYYY-MM-DD date by whole days. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (to - from). Both YYYY-MM-DD. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const t = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === value;
}

/** "D-3", "D-Day" (today), "D+2" (already passed). */
export function formatDDay(n: number): string {
  if (n > 0) return `D-${n}`;
  if (n === 0) return 'D-Day';
  return `D+${-n}`;
}
