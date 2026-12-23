import { describe, it, expect } from 'vitest';
import { buildIcsCalendar, escapeIcsText, foldIcsLine, sessionEvents, goalEvent } from '../src/index';

const NOW = new Date('2026-12-20T03:00:00Z');

const session = {
  id: 7,
  year: 2027,
  round: 1,
  stage: 'written' as const,
  regStart: '2026-12-10',
  regEnd: '2026-12-25',
  examStart: '2027-01-20',
  resultDate: '2027-02-05',
  sourceUrl: 'https://www.dataq.or.kr/x',
  cert: { name: 'SQLD (SQL 개발자)', officialUrl: null },
};

function events(ics: string): string[][] {
  // Unfold continuation lines, then split into VEVENT blocks.
  const unfolded = ics.replace(/\r\n /g, '');
  return unfolded.split('BEGIN:VEVENT').slice(1).map((b) => b.split('\r\n'));
}

describe('ICS builder', () => {
  it('a session makes four all-day VEVENTs with stable UIDs and exclusive DTEND', () => {
    const ics = buildIcsCalendar({ name: 'CertiHelp', events: sessionEvents(session), now: NOW });
    const blocks = events(ics);
    expect(blocks).toHaveLength(4);
    const uids = blocks.map((b) => b.find((l) => l.startsWith('UID:')));
    expect(uids).toEqual([
      'UID:session-7-reg-start@certihelp',
      'UID:session-7-reg-end@certihelp',
      'UID:session-7-exam@certihelp',
      'UID:session-7-result@certihelp',
    ]);
    const starts = blocks.map((b) => b.find((l) => l.startsWith('DTSTART')));
    expect(starts).toEqual([
      'DTSTART;VALUE=DATE:20261210',
      'DTSTART;VALUE=DATE:20261225',
      'DTSTART;VALUE=DATE:20270120',
      'DTSTART;VALUE=DATE:20270205',
    ]);
    // DTEND is the day after the last day (exclusive), so a one-day event spans exactly one day.
    expect(blocks[2]).toContain('DTEND;VALUE=DATE:20270121');
    expect(blocks[2]).toContain('SUMMARY:SQLD (SQL 개발자) 2027년 1회 필기 시험');
  });

  it('uses CRLF line endings and the calendar header', () => {
    const ics = buildIcsCalendar({ name: '내 일정', events: sessionEvents(session), now: NOW });
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/\n/);
    expect(ics).toContain('X-WR-TIMEZONE:Asia/Seoul');
    expect(ics).toContain('X-WR-CALNAME:내 일정');
    expect(ics).toContain('DTSTAMP:20261220T030000Z');
  });

  it('skips registration dates that are not published', () => {
    const ics = buildIcsCalendar({
      name: 'x',
      events: sessionEvents({ ...session, regStart: null, regEnd: null, resultDate: null }),
      now: NOW,
    });
    expect(events(ics)).toHaveLength(1);
  });

  it('escapes text values: backslash, comma, semicolon and newlines', () => {
    expect(escapeIcsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    const ics = buildIcsCalendar({
      name: 'x',
      events: [{ uid: 'u1', date: '2027-01-01', summary: '시험; 1차, 필기', description: 'line1\nline2' }],
      now: NOW,
    });
    expect(ics).toContain('SUMMARY:시험\\; 1차\\, 필기');
    expect(ics).toContain('DESCRIPTION:line1\\nline2');
  });

  it('folds lines longer than 75 octets without splitting a Korean character', () => {
    const long = '가'.repeat(60); // 180 octets
    const folded = foldIcsLine(`SUMMARY:${long}`);
    for (const part of folded.split('\r\n')) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    }
    expect(folded.split('\r\n').map((p, i) => (i === 0 ? p : p.slice(1))).join('')).toBe(`SUMMARY:${long}`);
    const ics = buildIcsCalendar({ name: 'x', events: [{ uid: 'u', date: '2027-01-01', summary: long }], now: NOW });
    expect(ics).toMatch(/\r\n /);
  });

  it('a goal becomes an all-day event on its target date', () => {
    const ev = goalEvent({ id: 3, targetDate: '2027-01-20', cert: { name: 'SQLD' } });
    expect(ev).toMatchObject({ uid: 'goal-3', date: '2027-01-20', summary: 'SQLD 목표 시험' });
    const ics = buildIcsCalendar({ name: 'x', events: [ev], now: NOW });
    expect(ics).toContain('DTSTART;VALUE=DATE:20270120');
    expect(ics).toContain('UID:goal-3@certihelp');
  });
});
