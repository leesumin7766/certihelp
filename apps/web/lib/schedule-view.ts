// Server-side presentation helpers for schedules and goals (they need the core date functions). Pure, so they are
// unit-tested. Client components import lib/schedule-labels.ts instead.
import { daysBetween, formatDDay, type ScheduledSession } from '@certihelp/core';
import { formatDate, sessionLabel } from './schedule-labels';
import { DAY_EVENT_LABEL, type CalSession, type DayEventKind } from './calendar-events';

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

/**
 * Where a session's page-link to the official site goes: the session's own announcement, else the agency's site. A predicted
 * round has no announcement yet, so it links to the official schedule page (the source_url the prediction carries).
 */
export function announcementUrl(s: Pick<ScheduledSession, 'sourceUrl'> & { cert: { officialUrl: string | null } }): string | null {
  return s.sourceUrl ?? s.cert.officialUrl;
}

/** "최종 확인 2026.12.20", or a note that no date was recorded. */
export function checkedLabel(checkedAt: string | null): string {
  return checkedAt ? `최종 확인 ${formatDate(checkedAt)}` : '최종 확인일 미기록';
}

// ---- Calendar and agenda helpers (server side) ----

/** The fields the calendar needs, from a scheduled session. */
export function toCalSession(s: ScheduledSession): CalSession {
  return {
    id: s.id,
    key: s.key,
    predicted: s.predicted,
    certId: s.cert.id,
    certSlug: s.cert.slug,
    certName: s.cert.name,
    roundLabel: sessionLabel(s),
    regStart: s.regStart,
    regEnd: s.regEnd,
    examStart: s.examStart,
    resultDate: s.resultDate,
  };
}

/** The next dated event of a session on or after `today`: 접수 시작/마감, 시험일 or 합격 발표. Null when all have passed. */
export function nextEvent(
  s: Pick<ScheduledSession, 'regStart' | 'regEnd' | 'examStart' | 'resultDate'>,
  today: string,
): { kind: DayEventKind; label: string; date: string } | null {
  const candidates: { kind: DayEventKind; date: string | null }[] = [
    { kind: 'reg-start', date: s.regStart },
    { kind: 'reg-end', date: s.regEnd },
    { kind: 'exam', date: s.examStart },
    { kind: 'result', date: s.resultDate },
  ];
  const next = candidates
    .filter((c): c is { kind: DayEventKind; date: string } => c.date !== null && c.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || kindOrder(a.kind) - kindOrder(b.kind))[0];
  return next ? { kind: next.kind, label: DAY_EVENT_LABEL[next.kind], date: next.date } : null;
}

function kindOrder(k: DayEventKind): number {
  return { 'reg-start': 0, 'reg-end': 1, exam: 2, result: 3 }[k];
}
