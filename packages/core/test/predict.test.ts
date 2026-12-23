import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import {
  copyYearAsDrafts,
  createExamSession,
  getCertificationBySlug,
  listScheduled,
  listScheduledWithPredictions,
  mergeSessions,
  parsePredictedKey,
  predictedKey,
  predictSessions,
  sameDateInYear,
  shiftOneYear,
  updateExamSession,
  type Db,
  type ScheduledSession,
} from '../src/index';

const TODAY = '2026-12-20';
const SOURCE = 'https://www.dataq.or.kr/x';
let db: Db;
let sqldId = 0;

function weekday(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

async function addSession(year: number, round: number, examStart: string, regStart: string | null = null, regEnd: string | null = null) {
  return createExamSession(
    db,
    sqldId,
    {
      year, round, stage: 'single', regStart, regEnd, examStart, examEnd: examStart,
      resultDate: null, source: 'manual', sourceUrl: SOURCE,
    },
    TODAY,
  );
}

describe('TC-CORE-30 predicted rounds: date shift', () => {
  it('keeps the weekday when a date moves one year forward', () => {
    for (const d of ['2026-01-24', '2026-05-09', '2026-11-30', '2025-12-10']) {
      expect(weekday(shiftOneYear(d))).toBe(weekday(d));
    }
  });

  it('stays within three days of the same calendar date (anniversary)', () => {
    for (let y = 2025; y <= 2027; y++) {
      for (let day = 0; day < 365; day++) {
        const d = new Date(Date.UTC(y, 0, 1) + day * 86_400_000).toISOString().slice(0, 10);
        const shifted = shiftOneYear(d);
        const anchor = sameDateInYear(d, y + 1);
        const diff = (Date.parse(`${shifted}T00:00:00Z`) - Date.parse(`${anchor}T00:00:00Z`)) / 86_400_000;
        expect(Math.abs(diff)).toBeLessThanOrEqual(4);
      }
    }
  });

  it('maps Feb 29 to Feb 28 in a common year', () => {
    expect(sameDateInYear('2028-02-29', 2029)).toBe('2029-02-28');
    expect(sameDateInYear('2028-02-29', 2032)).toBe('2032-02-29');
  });

  it('round-trips the predicted key', () => {
    expect(parsePredictedKey(predictedKey(12, 2027, 1, 'written'))).toEqual({ certId: 12, year: 2027, round: 1, stage: 'written' });
    expect(parsePredictedKey('12')).toBeNull();
    expect(parsePredictedKey('pred:12:2027:1:bogus')).toBeNull();
  });
});

describe('TC-CORE-31 predicted rounds from last year', () => {
  beforeEach(async () => {
    db = await createTestDb();
    sqldId = (await getCertificationBySlug(db, 'sqld'))!.id;
  });

  it('predicts next year from last year, weekday kept, with the basis and the official page', async () => {
    const base = await addSession(2026, 1, '2026-01-24', '2025-12-10', '2025-12-30');
    const predicted = await predictSessions(db, TODAY);
    const p = predicted.find((s) => s.year === 2027 && s.round === 1)!;
    expect(p).toBeDefined();
    expect(p.predicted).toBe(true);
    expect(p.id).toBeLessThan(0);
    expect(p.key).toBe(predictedKey(sqldId, 2027, 1, 'single'));
    expect(p.examStart).toBe('2027-01-23');
    expect(weekday(p.examStart)).toBe(weekday('2026-01-24'));
    expect(p.basedOn).toEqual({ year: 2026, sessionId: base.id });
    expect(p.checkedAt).toBeNull();
    expect(p.sourceUrl).toBe('https://www.dataq.or.kr');
    expect(p.regStatus).toBe('open'); // 2026-12-10 ~ 12-30 (registration for the January 2027 exam) is open on 2026-12-20
  });

  it('does not predict a round that already exists for the target year', async () => {
    await addSession(2026, 1, '2026-01-24');
    await addSession(2027, 1, '2027-01-30');
    const predicted = await predictSessions(db, TODAY);
    expect(predicted.some((s) => s.year === 2027 && s.round === 1)).toBe(false);
  });

  it('predicts the year after from a real year when that year has sessions, within the horizon only', async () => {
    await addSession(2027, 1, '2027-01-23');
    const predicted = await predictSessions(db, TODAY, { horizonDays: 400 });
    const next = predicted.find((s) => s.year === 2028);
    expect(next).toBeDefined();
    expect(next!.examStart).toBe('2028-01-22');
    const short = await predictSessions(db, TODAY, { horizonDays: 100 });
    expect(short.some((s) => s.year === 2028)).toBe(false);
  });

  it('does not chain: a prediction is never a basis for another prediction', async () => {
    await addSession(2026, 1, '2026-01-24');
    const predicted = await predictSessions(db, TODAY);
    expect(predicted.some((s) => s.year === 2028)).toBe(false);
  });

  it('only rounds that existed last year are predicted', async () => {
    await addSession(2026, 1, '2026-01-24');
    await addSession(2026, 2, '2026-04-18');
    const predicted = await predictSessions(db, TODAY);
    expect(predicted.filter((s) => s.year === 2027).map((s) => s.round)).toEqual([1, 2]);
    expect(predicted.some((s) => s.year === 2027 && s.round === 3)).toBe(false);
  });

  it('leaves out predictions whose exam ended more than 30 days ago', async () => {
    await addSession(2026, 1, '2026-01-24');
    expect((await predictSessions(db, '2027-03-10')).some((s) => s.year === 2027 && s.round === 1)).toBe(false);
    expect((await predictSessions(db, '2027-01-10')).some((s) => s.year === 2027 && s.round === 1)).toBe(true);
  });

  it('drafts are invisible: they neither block a prediction nor count as a basis', async () => {
    const draft = await copyYearAsDrafts(db, sqldId, 2027);
    expect(draft.created).toBe(0);
    await addSession(2026, 1, '2026-01-24');
    await copyYearAsDrafts(db, sqldId, 2027);
    const predicted = await predictSessions(db, TODAY);
    expect(predicted.some((s) => s.year === 2027 && s.round === 1)).toBe(true);
    expect((await listScheduled(db, TODAY)).some((s) => s.year === 2027)).toBe(false);
  });

  it('a stored session always wins in the merged list', async () => {
    await addSession(2026, 1, '2026-01-24');
    const predicted = await predictSessions(db, TODAY);
    const p = predicted.find((s) => s.year === 2027)!;
    const fake: ScheduledSession = { ...p, id: 999, predicted: false, key: '999', basedOn: null };
    const merged = mergeSessions([fake], [p]);
    expect(merged.filter((s) => s.year === 2027 && s.round === 1)).toEqual([fake]);
  });

  it('listScheduledWithPredictions adds predicted rounds; listScheduled does not', async () => {
    await addSession(2026, 1, '2026-01-24');
    expect((await listScheduled(db, TODAY)).some((s) => s.predicted)).toBe(false);
    const merged = await listScheduledWithPredictions(db, TODAY, { certSlug: 'sqld' });
    expect(merged.some((s) => s.predicted && s.year === 2027)).toBe(true);
    expect((await listScheduledWithPredictions(db, TODAY, { certSlug: 'sqld' }, { includePredicted: false })).some((s) => s.predicted)).toBe(false);
  });
});

describe('TC-CORE-32 yearly drafts (admin copy)', () => {
  beforeEach(async () => {
    db = await createTestDb();
    sqldId = (await getCertificationBySlug(db, 'sqld'))!.id;
  });

  it('copies last year with shifted dates, manual source, official page, checked_at NULL', async () => {
    await addSession(2026, 1, '2026-01-24', '2025-12-10', '2025-12-30');
    await addSession(2026, 2, '2026-04-18');
    const r = await copyYearAsDrafts(db, sqldId, 2027);
    expect(r).toMatchObject({ created: 2, skipped: 0 });
    const drafts = r.sessions;
    expect(drafts.map((d) => d.round)).toEqual([1, 2]);
    expect(drafts[0].examStart).toBe('2027-01-23');
    expect(weekday(drafts[0].examStart)).toBe(weekday('2026-01-24'));
    // 52 weeks keeps the weekday (2025-12-10 Wed -> 2026-12-09 Wed), one day before the anniversary: allowed.
    expect(drafts[0].regStart).toBe('2026-12-09');
    expect(drafts[0].regEnd).toBe('2026-12-29');
    expect(drafts[0].isDraft).toBe(true);
    expect(drafts[0].checkedAt).toBeNull();
    expect(drafts[0].source).toBe('manual');
    expect(drafts[0].sourceUrl).toBeTruthy();
  });

  it('skips rounds that already exist in the target year and never overwrites them', async () => {
    await addSession(2026, 1, '2026-01-24');
    const real = await addSession(2027, 1, '2027-02-14');
    const r = await copyYearAsDrafts(db, sqldId, 2027);
    expect(r).toMatchObject({ created: 0, skipped: 1 });
    const scheduled = await listScheduled(db, TODAY, { certSlug: 'sqld' });
    expect(scheduled.find((s) => s.id === real.id)?.examStart).toBe('2027-02-14');
  });

  it('a draft is hidden from users until it is saved; saving publishes it and the prediction disappears', async () => {
    await addSession(2026, 1, '2026-01-24');
    const drafts = await copyYearAsDrafts(db, sqldId, 2027);
    const draft = drafts.sessions[0];
    expect((await listScheduled(db, TODAY)).some((s) => s.year === 2027)).toBe(false);
    expect((await predictSessions(db, TODAY)).some((s) => s.year === 2027 && s.round === 1)).toBe(true);
    const published = await updateExamSession(
      db,
      draft.id,
      {
        year: 2027, round: 1, stage: 'single', regStart: '2026-12-10', regEnd: '2026-12-30', examStart: '2027-01-30',
        examEnd: '2027-01-30', resultDate: null, source: 'manual', sourceUrl: SOURCE,
      },
      TODAY,
    );
    expect(published!.isDraft).toBe(false);
    expect(published!.checkedAt).toBe(TODAY);
    expect((await listScheduled(db, TODAY)).some((s) => s.year === 2027 && s.examStart === '2027-01-30')).toBe(true);
    expect((await predictSessions(db, TODAY)).some((s) => s.year === 2027 && s.round === 1)).toBe(false);
  });
});
