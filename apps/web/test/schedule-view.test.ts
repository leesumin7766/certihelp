import { describe, it, expect } from 'vitest';
import { dDayOf, formatDate, registrationCountdown, registrationPeriod, sessionLabel, announcementUrl } from '../lib/schedule-view';

const TODAY = '2026-12-20';

describe('TC-DASH-UNIT schedule view helpers', () => {
  it('formats dates and periods, and says so when they are unknown', () => {
    expect(formatDate('2027-01-20')).toBe('2027.01.20');
    expect(formatDate(null)).toBe('미정');
    expect(registrationPeriod({ regStart: '2026-12-10', regEnd: '2026-12-25' })).toBe('2026.12.10 ~ 2026.12.25');
    expect(registrationPeriod({ regStart: null, regEnd: null })).toBe('접수 일정 미정');
  });

  it('labels sessions by round and stage', () => {
    expect(sessionLabel({ year: 2027, round: 1, stage: 'written' })).toBe('2027년 1회 필기');
    expect(sessionLabel({ year: 2027, round: 2, stage: 'single' })).toBe('2027년 2회');
  });

  it('countdowns: open counts to reg_end (today is 마감), upcoming counts to reg_start', () => {
    const open = { regStatus: 'open' as const, regStart: '2026-12-10', regEnd: '2026-12-25' };
    expect(registrationCountdown(open, TODAY)).toBe('D-5 마감');
    expect(registrationCountdown({ ...open, regEnd: TODAY }, TODAY)).toBe('오늘 마감');
    const upcoming = { regStatus: 'upcoming' as const, regStart: '2027-01-02', regEnd: '2027-01-10' };
    expect(registrationCountdown(upcoming, TODAY)).toBe('D-13 시작');
    expect(registrationCountdown({ regStatus: 'closed', regStart: null, regEnd: null }, TODAY)).toBeNull();
  });

  it('D-day of a target date: future, today, past', () => {
    expect(dDayOf('2027-01-20', TODAY)).toBe('D-31');
    expect(dDayOf(TODAY, TODAY)).toBe('D-Day');
    expect(dDayOf('2026-12-18', TODAY)).toBe('D+2');
  });

  it('announcement link prefers the session source, then the agency site', () => {
    expect(announcementUrl({ sourceUrl: 'https://a.example/n/1', cert: { officialUrl: 'https://b.example' } })).toBe('https://a.example/n/1');
    expect(announcementUrl({ sourceUrl: null, cert: { officialUrl: 'https://b.example' } })).toBe('https://b.example');
    expect(announcementUrl({ sourceUrl: null, cert: { officialUrl: null } })).toBeNull();
  });
});
