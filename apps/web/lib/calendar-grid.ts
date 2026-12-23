// Pure calendar helpers for the month grid, week grouping and the daily question quota. No imports from the database
// package, so client components can use them too. Dates are YYYY-MM-DD (Seoul calendar dates, see todayInSeoul).

export interface MonthCell {
  /** YYYY-MM-DD */
  date: string;
  day: number;
  inMonth: boolean;
  /** 0 = Sunday … 6 = Saturday */
  dow: number;
}

const MONTH_KEY = /^(\d{4})-(\d{2})$/;
const ORDINALS = ['첫째', '둘째', '셋째', '넷째', '다섯째', '여섯째'];
export const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토'] as const;

function utc(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day);
}

function iso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDaysYmd(date: string, days: number): string {
  return iso(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000);
}

/** Whole days from `from` to `to`. */
export function diffDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function dowOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function daysInMonth(year: number, month: number): number {
  return new Date(utc(year, month + 1, 0)).getUTCDate();
}

/**
 * The month as weeks, Sunday first (Korean convention). Each week has seven cells; the leading and trailing cells belong
 * to the neighbouring months (inMonth = false). The grid has as many weeks as the month needs (4 to 6).
 */
export function buildMonthGrid(year: number, month: number): MonthCell[][] {
  const firstDow = new Date(utc(year, month, 1)).getUTCDay();
  const rows = Math.ceil((firstDow + daysInMonth(year, month)) / 7);
  const start = utc(year, month, 1) - firstDow * 86_400_000;
  const cells: MonthCell[] = [];
  for (let i = 0; i < rows * 7; i++) {
    const ms = start + i * 86_400_000;
    const d = new Date(ms);
    cells.push({
      date: iso(ms),
      day: d.getUTCDate(),
      inMonth: d.getUTCMonth() === month - 1 && d.getUTCFullYear() === year,
      dow: d.getUTCDay(),
    });
  }
  const weeks: MonthCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Reads ?month=YYYY-MM. Anything else (or a month out of range) falls back to the month of `today`. */
/** First and last date shown by buildMonthGrid (including the neighbouring months' cells). */
export function monthGridRange(year: number, month: number): { from: string; to: string } {
  const weeks = buildMonthGrid(year, month);
  return { from: weeks[0][0].date, to: weeks[weeks.length - 1][6].date };
}

export function parseMonthParam(value: string | undefined, today: string): { year: number; month: number } {
  const m = value ? MONTH_KEY.exec(value) : null;
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12) return { year, month };
  }
  return { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
}

export function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** The month `delta` months away, handling the year boundary. */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

export function monthLabel(year: number, month: number): string {
  return `${year}년 ${month}월`;
}

/** The Sunday that starts the week containing `date`. */
export function weekStartOf(date: string): string {
  return addDaysYmd(date, -dowOf(date));
}

/**
 * "이번 주", "다음 주", or "12월 넷째 주" (the ordinal is the week of the month, counted from the week that contains the
 * 1st, Sunday start). `today` decides the first two.
 */
export function weekGroupLabel(date: string, today: string): string {
  const offset = diffDays(weekStartOf(today), weekStartOf(date)) / 7;
  if (offset === 0) return '이번 주';
  if (offset === 1) return '다음 주';
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const firstDow = dowOf(`${year}-${String(month).padStart(2, '0')}-01`);
  const nth = Math.ceil((day + firstDow) / 7);
  return `${month}월 ${ORDINALS[nth - 1] ?? `${nth}번째`} 주`;
}

/** Groups items by the week of their date, keeping the input order (sort first). */
export function groupByWeek<T>(items: T[], getDate: (item: T) => string, today: string): { key: string; label: string; items: T[] }[] {
  const groups: { key: string; label: string; items: T[] }[] = [];
  for (const item of items) {
    const date = getDate(item);
    const key = weekStartOf(date);
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.items.push(item);
    } else {
      groups.push({ key, label: weekGroupLabel(date, today), items: [item] });
    }
  }
  return groups;
}

/**
 * "오늘 N문제 풀기": the questions still unsolved spread over the days left, at least 5 a day, never more than what is
 * left. Zero when nothing is left.
 */
export function dailyQuota(remaining: number, daysLeft: number): number {
  if (remaining <= 0) return 0;
  const days = Math.max(1, daysLeft);
  return Math.min(remaining, Math.max(5, Math.ceil(remaining / days)));
}

/** A registration deadline within three days (today counts) gets the warning color. */
export function closingSoon(regEnd: string | null, today: string): boolean {
  if (!regEnd) return false;
  const n = diffDays(today, regEnd);
  return n >= 0 && n <= 3;
}
