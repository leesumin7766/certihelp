import { describe, it, expect } from 'vitest';
import {
  buildMonthGrid,
  closingSoon,
  dailyQuota,
  groupByWeek,
  parseMonthParam,
  shiftMonth,
  weekGroupLabel,
} from '../lib/calendar-grid';
import { dayKinds, eventsOnDay, regBarsForWeek, weekDates, type CalSession } from '../lib/calendar-events';

const TODAY = '2026-12-20'; // a Sunday

describe('TC-CAL-UNIT month grid', () => {
  it('is Sunday first, with leading and trailing days from the neighbouring months', () => {
    // December 2026 starts on a Tuesday: the first row starts on Sunday 2026-11-29.
    const weeks = buildMonthGrid(2026, 12);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0][0]).toMatchObject({ date: '2026-11-29', dow: 0, inMonth: false });
    expect(weeks[0][2]).toMatchObject({ date: '2026-12-01', dow: 2, inMonth: true, day: 1 });
    const last = weeks[weeks.length - 1];
    expect(last[6].dow).toBe(6);
    expect(last.some((c) => !c.inMonth)).toBe(true);
    // Every in-month day appears exactly once.
    const inMonth = weeks.flat().filter((c) => c.inMonth).map((c) => c.date);
    expect(inMonth).toHaveLength(31);
    expect(new Set(inMonth).size).toBe(31);
  });

  it('uses as many rows as the month needs (4 to 6)', () => {
    // February 2026 starts on a Sunday and has 28 days: exactly four rows. February 2027 starts on a Monday: five.
    expect(buildMonthGrid(2026, 2)).toHaveLength(4);
    expect(buildMonthGrid(2027, 2)).toHaveLength(5);
    // August 2026 starts on a Saturday with 31 days: six rows.
    expect(buildMonthGrid(2026, 8)).toHaveLength(6);
  });

  it('reads ?month=YYYY-MM and falls back to the current month otherwise', () => {
    expect(parseMonthParam('2027-03', TODAY)).toEqual({ year: 2027, month: 3 });
    expect(parseMonthParam('2027-13', TODAY)).toEqual({ year: 2026, month: 12 });
    expect(parseMonthParam('garbage', TODAY)).toEqual({ year: 2026, month: 12 });
    expect(parseMonthParam(undefined, TODAY)).toEqual({ year: 2026, month: 12 });
  });

  it('moves between months across the year boundary', () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth(2027, 1, -1)).toEqual({ year: 2026, month: 12 });
  });
});

describe('TC-CAL-UNIT week grouping', () => {
  it('labels this week and next week, then "N월 <ordinal> 주"', () => {
    expect(weekGroupLabel('2026-12-22', TODAY)).toBe('이번 주');
    expect(weekGroupLabel('2026-12-28', TODAY)).toBe('다음 주');
    // 2027-01-01 is a Friday: the week of Sun 12-27 .. Sat 01-02 is the 1st week; 01-03 .. 01-09 is the 2nd, 01-10 .. 01-16 the 3rd.
    expect(weekGroupLabel('2027-01-12', TODAY)).toBe('1월 셋째 주');
    // 2026-12-20 is in the fourth week of December (the week that contains the 1st is the first).
    expect(weekGroupLabel('2026-12-30', '2026-12-01')).toBe('12월 다섯째 주');
  });

  it('groups sorted items into consecutive weeks, keeping order', () => {
    const items = ['2026-12-21', '2026-12-23', '2026-12-29', '2027-01-06'];
    const groups = groupByWeek(items, (d) => d, TODAY);
    expect(groups.map((g) => g.label)).toEqual(['이번 주', '다음 주', '1월 둘째 주']);
    expect(groups[0].items).toEqual(['2026-12-21', '2026-12-23']);
  });
});

describe('TC-CAL-UNIT today strip quota', () => {
  it('spreads the unsolved questions over the days left, at least 5 a day, never more than remain', () => {
    expect(dailyQuota(100, 20)).toBe(5); // 100/20 = 5
    expect(dailyQuota(100, 10)).toBe(10); // 100/10
    expect(dailyQuota(12, 30)).toBe(5); // min 5, but only 12 left
    expect(dailyQuota(3, 30)).toBe(3); // never more than what is left
    expect(dailyQuota(0, 30)).toBe(0); // nothing left
    expect(dailyQuota(50, 0)).toBe(50); // the exam day or past: everything left today
  });
});

describe('TC-CAL-UNIT registration deadlines', () => {
  it('a deadline within three days (today counts) is "closing soon"', () => {
    expect(closingSoon('2026-12-20', TODAY)).toBe(true);
    expect(closingSoon('2026-12-23', TODAY)).toBe(true);
    expect(closingSoon('2026-12-24', TODAY)).toBe(false);
    expect(closingSoon('2026-12-19', TODAY)).toBe(false);
    expect(closingSoon(null, TODAY)).toBe(false);
  });
});

const sqld: CalSession = {
  id: 1,
  key: '1',
  predicted: false,
  certId: 1,
  certSlug: 'sqld',
  certName: 'SQLD',
  roundLabel: '2027년 1회',
  regStart: '2026-12-18',
  regEnd: '2026-12-25',
  examStart: '2027-01-20',
  resultDate: '2027-02-05',
};
const adsp: CalSession = {
  id: 2,
  key: '2',
  predicted: false,
  certId: 2,
  certSlug: 'adsp',
  certName: 'ADsP',
  roundLabel: '2027년 1회',
  regStart: '2026-12-22',
  regEnd: '2026-12-23',
  examStart: '2027-01-30',
  resultDate: null,
};

describe('TC-CAL-UNIT calendar markers', () => {
  it('a registration period becomes a bar clipped to each week it touches', () => {
    // Week of 2026-12-20 (Sun) .. 2026-12-26 (Sat): SQLD 접수 12/18–12/25 starts before the week.
    const bars = regBarsForWeek([sqld], weekDates('2026-12-20'), TODAY);
    expect(bars).toHaveLength(1);
    expect(bars[0]).toMatchObject({ sessionId: 1, startCol: 0, endCol: 5, lane: 0 });
    expect(bars[0].from).toBe('2026-12-18'); // the original start, so the bar is cut flat on the left
    expect(bars[0].to).toBe('2026-12-25');
  });

  it('overlapping registrations stack in separate lanes', () => {
    const bars = regBarsForWeek([sqld, adsp], weekDates('2026-12-20'), TODAY);
    const lanes = Object.fromEntries(bars.map((b) => [b.sessionId, b.lane]));
    expect(lanes[1]).not.toBe(lanes[2]);
    expect(bars.find((b) => b.sessionId === 2)!.closingSoon).toBe(true);
  });

  it('exam and result dates are dots, and the day agenda lists the events of that day', () => {
    expect(dayKinds([sqld, adsp], '2027-01-20')).toEqual(['exam']);
    expect(dayKinds([sqld, adsp], '2027-02-05')).toEqual(['result']);
    expect(eventsOnDay([sqld, adsp], '2026-12-23').map((e) => `${e.kind}:${e.session.certName}`)).toEqual(['reg-end:ADsP']);
    expect(eventsOnDay([sqld, adsp], '2026-12-22').map((e) => `${e.kind}:${e.session.certName}`)).toEqual(['reg-start:ADsP']);
  });
});
