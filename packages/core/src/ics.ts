// iCalendar (RFC 5545) builder for the 캘린더에 추가 links. Pure: no database access, so it is unit-tested directly.
// All events are all-day dates in Asia/Seoul (the calendar's X-WR-TIMEZONE). Lines end with CRLF; long lines are folded
// at 75 octets; text values escape backslash, comma, semicolon and newline.
import type { ExamSession, Goal, ScheduledSession } from './schema';
import { addDays } from './date';

export interface IcsEvent {
  /** Stable across downloads, so a calendar app updates the event instead of duplicating it. */
  uid: string;
  /** First day, YYYY-MM-DD (all-day). */
  date: string;
  /** Last day, YYYY-MM-DD, inclusive. Defaults to `date`. */
  endDate?: string;
  summary: string;
  description?: string;
  url?: string;
}

const STAGE_LABEL: Record<ExamSession['stage'], string> = { written: '필기', practical: '실기', single: '' };
const DOMAIN = 'certihelp';

/** Escapes a TEXT value (RFC 5545 section 3.3.11). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** Folds one content line at 75 octets: continuation lines start with a single space. Never splits a UTF-8 character. */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  let limit = 75;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    if (size + bytes > limit) {
      parts.push(current);
      current = '';
      size = 0;
      limit = 74; // continuation lines carry a leading space
    }
    current += ch;
    size += bytes;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/** Stamp used for DTSTAMP, e.g. 20261220T000000Z. */
function stamp(now: Date): string {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function dateValue(iso: string): string {
  return iso.replaceAll('-', '');
}

function eventBlock(e: IcsEvent, now: Date): string[] {
  const end = addDays(e.endDate ?? e.date, 1); // DTEND of an all-day event is exclusive
  const lines = [
    'BEGIN:VEVENT',
    `UID:${e.uid}@${DOMAIN}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART;VALUE=DATE:${dateValue(e.date)}`,
    `DTEND;VALUE=DATE:${dateValue(end)}`,
    `SUMMARY:${escapeIcsText(e.summary)}`,
  ];
  if (e.description) lines.push(`DESCRIPTION:${escapeIcsText(e.description)}`);
  if (e.url) lines.push(`URL:${escapeIcsText(e.url)}`);
  lines.push('TRANSP:TRANSPARENT', 'END:VEVENT');
  return lines;
}

/** A whole VCALENDAR document. `name` is shown by calendar apps as the calendar's title. */
export function buildIcsCalendar(opts: { name: string; events: IcsEvent[]; now?: Date }): string {
  const now = opts.now ?? new Date();
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CertiHelp//Exam Schedule//KO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(opts.name)}`,
    'X-WR-TIMEZONE:Asia/Seoul',
  ];
  for (const e of opts.events) lines.push(...eventBlock(e, now));
  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

/** Sessions' calendar entries: 접수 시작, 접수 마감, 시험일, 발표일. Dates that are not published are left out. */
export function sessionEvents(
  s: Pick<ScheduledSession, 'id' | 'examStart' | 'regStart' | 'regEnd' | 'resultDate' | 'sourceUrl' | 'year' | 'round' | 'stage'> & {
    cert: { name: string; officialUrl?: string | null };
  },
): IcsEvent[] {
  const stageText = STAGE_LABEL[s.stage] ? ` ${STAGE_LABEL[s.stage]}` : '';
  const label = `${s.cert.name} ${s.year}년 ${s.round}회${stageText}`;
  const url = s.sourceUrl ?? s.cert.officialUrl ?? undefined;
  const note = '접수 전 공식 사이트에서 다시 확인하세요.';
  const events: IcsEvent[] = [];
  if (s.regStart) {
    events.push({ uid: `session-${s.id}-reg-start`, date: s.regStart, summary: `${label} 접수 시작`, description: note, url });
  }
  if (s.regEnd) {
    events.push({ uid: `session-${s.id}-reg-end`, date: s.regEnd, summary: `${label} 접수 마감`, description: note, url });
  }
  events.push({ uid: `session-${s.id}-exam`, date: s.examStart, summary: `${label} 시험`, description: note, url });
  if (s.resultDate) {
    events.push({ uid: `session-${s.id}-result`, date: s.resultDate, summary: `${label} 합격자 발표`, description: note, url });
  }
  return events;
}

/** The 목표 시험 entry of the personal feed. */
export function goalEvent(g: Pick<Goal, 'id' | 'targetDate'> & { cert: { name: string } }): IcsEvent {
  return {
    uid: `goal-${g.id}`,
    date: g.targetDate,
    summary: `${g.cert.name} 목표 시험`,
    description: 'CertiHelp에 등록한 목표 시험 날짜입니다.',
  };
}
