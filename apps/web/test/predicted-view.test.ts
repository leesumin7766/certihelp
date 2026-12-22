import { describe, it, expect } from 'vitest';
import { isQnetUrl, prepareHrefFor } from '../lib/schedule-labels';
import { regBarsForWeek, eventsOnDay, type CalSession } from '../lib/calendar-events';

const base = (over: Partial<CalSession>): CalSession => ({
  id: -1,
  key: 'pred:3:2027:1:single',
  predicted: true,
  certId: 3,
  certSlug: 'info-processing-engineer',
  certName: '정보처리기사',
  roundLabel: '2027년 1회',
  regStart: '2026-12-30',
  regEnd: '2027-01-08',
  examStart: '2027-01-23',
  resultDate: null,
  ...over,
});

describe('TC-WEB-PRED predicted rounds in the web layer', () => {
  it('prepare links carry the key, so a predicted round is preselected by its key', () => {
    const ref = (key: string) => ({ key, cert: { slug: 'info-processing-engineer' } });
    expect(prepareHrefFor(ref('pred:3:2027:1:single'))).toBe('/certs/info-processing-engineer?session=pred%3A3%3A2027%3A1%3Asingle#prepare');
    expect(prepareHrefFor(ref('7'))).toBe('/certs/info-processing-engineer?session=7#prepare');
  });

  it('recognises Q-Net links for the 큐넷 button label', () => {
    expect(isQnetUrl('https://www.q-net.or.kr/crf021.do?id=crf02101&gSite=Q&gId=')).toBe(true);
    expect(isQnetUrl('https://www.dataq.or.kr')).toBe(false);
    expect(isQnetUrl(null)).toBe(false);
  });

  it('a predicted registration bar is marked predicted and keeps its key; an official one is not', () => {
    const week = ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
    const bars = regBarsForWeek([base({}), base({ id: 4, key: '4', predicted: false, regStart: '2026-12-28', regEnd: '2026-12-29' })], week, '2026-12-20');
    const predicted = bars.find((b) => b.sessionKey.startsWith('pred:'))!;
    const official = bars.find((b) => b.sessionKey === '4')!;
    expect(predicted.predicted).toBe(true);
    expect(official.predicted).toBe(false);
  });

  it('the day agenda lists a predicted exam under its key', () => {
    const events = eventsOnDay([base({})], '2027-01-23');
    expect(events).toHaveLength(1);
    expect(events[0].session.predicted).toBe(true);
    expect(events[0].session.key).toBe('pred:3:2027:1:single');
  });
});
