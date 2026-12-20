// Server-side presentation helpers for schedules and goals (they need the core date functions). Pure, so they are
// unit-tested. Client components import lib/schedule-labels.ts instead.
import { daysBetween, formatDDay, type ScheduledSession } from '@certihelp/core';
import { formatDate } from './schedule-labels';

export {
  REG_STATUS_LABEL,
  REG_STATUS_BADGE,
  STAGE_LABEL,
  formatDate,
  registrationPeriod,
  sessionLabel,
} from './schedule-labels';

/** Short countdown for the registration status: "D-5 마감", "D-3 시작", "오늘 마감", or null when not applicable. */
export function registrationCountdown(
  s: Pick<ScheduledSession, 'regStatus' | 'regStart' | 'regEnd'>,
  today: string,
): string | null {
  if (s.regStatus === 'open' && s.regEnd) {
    const n = daysBetween(today, s.regEnd);
    return n === 0 ? '오늘 마감' : `${formatDDay(n)} 마감`;
  }
  if (s.regStatus === 'upcoming' && s.regStart) {
    const n = daysBetween(today, s.regStart);
    return n === 0 ? '오늘 시작' : `${formatDDay(n)} 시작`;
  }
  return null;
}

/** D-day of a date: "D-31", "D-Day", "D+2". */
export function dDayOf(targetDate: string, today: string): string {
  return formatDDay(daysBetween(today, targetDate));
}

/** Where the "접수 공고 보기" button goes: the session's own announcement, else the agency's site. */
export function announcementUrl(s: Pick<ScheduledSession, 'sourceUrl'> & { cert: { officialUrl: string | null } }): string | null {
  return s.sourceUrl ?? s.cert.officialUrl;
}

/** "최종 확인 2026.12.20", or a note that no date was recorded. */
export function checkedLabel(checkedAt: string | null): string {
  return checkedAt ? `최종 확인 ${formatDate(checkedAt)}` : '최종 확인일 미기록';
}
