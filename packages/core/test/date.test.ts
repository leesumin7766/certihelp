import { describe, it, expect } from 'vitest';
import { addDays, daysBetween, formatDDay, isIsoDate, seoulDateOf, todayInSeoul } from '../src/index';

describe('TC-CORE-19 Seoul dates', () => {
  it('todayInSeoul switches day at Seoul midnight (15:00 UTC), not at UTC midnight', () => {
    // 2026-12-19 23:59:59 in Seoul
    expect(todayInSeoul(new Date('2026-12-19T14:59:59.999Z'))).toBe('2026-12-19');
    // 2026-12-20 00:00:00 in Seoul
    expect(todayInSeoul(new Date('2026-12-19T15:00:00.000Z'))).toBe('2026-12-20');
  });

  it('todayInSeoul around UTC midnight: 00:00Z is already 09:00 the same Seoul day', () => {
    expect(todayInSeoul(new Date('2026-12-20T00:00:00.000Z'))).toBe('2026-12-20');
    expect(todayInSeoul(new Date('2026-12-19T23:59:59.999Z'))).toBe('2026-12-20');
    expect(todayInSeoul(new Date('2026-12-31T16:00:00.000Z'))).toBe('2027-01-01');
  });

  it('seoulDateOf buckets timestamps the same way', () => {
    expect(seoulDateOf('2026-12-19T14:59:59.999Z')).toBe('2026-12-19');
    expect(seoulDateOf('2026-12-19T15:00:00.000Z')).toBe('2026-12-20');
  });

  it('addDays and daysBetween work across month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(daysBetween('2026-12-20', '2027-01-01')).toBe(12);
    expect(daysBetween('2026-12-20', '2026-12-20')).toBe(0);
    expect(daysBetween('2026-12-20', '2026-12-17')).toBe(-3);
  });

  it('formatDDay', () => {
    expect(formatDDay(3)).toBe('D-3');
    expect(formatDDay(0)).toBe('D-Day');
    expect(formatDDay(-2)).toBe('D+2');
  });

  it('isIsoDate accepts only real calendar dates', () => {
    expect(isIsoDate('2026-12-20')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-1-5')).toBe(false);
    expect(isIsoDate('2026-12-20T00:00')).toBe(false);
    expect(isIsoDate(null)).toBe(false);
  });
});
