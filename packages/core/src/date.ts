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

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** The same calendar date (month and day) in `year`; Feb 29 falls back to Feb 28 in a common year. */
export function sameDateInYear(date: string, year: number): string {
  const md = date.slice(5);
  if (md === '02-29' && !isLeapYear(year)) return `${year}-02-28`;
  return `${year}-${md}`;
}

/** 52 weeks: the shift that keeps the weekday when a round moves to the next year. */
const YEAR_SHIFT_DAYS = 364;

/**
 * Moves one date one calendar year forward: last year's round (or its registration) becomes this year's. Shifting by 52
 * weeks keeps the weekday. When that lands more than three days before the same calendar date (one year on), a week is
 * added, so the date stays close to its anniversary. Used by predicted rounds and the admin's yearly drafts.
 */
export function shiftOneYear(date: string): string {
  let shifted = addDays(date, YEAR_SHIFT_DAYS);
  const anchor = sameDateInYear(date, Number(date.slice(0, 4)) + 1);
  if (daysBetween(shifted, anchor) > 3) shifted = addDays(shifted, 7);
  return shifted;
}
