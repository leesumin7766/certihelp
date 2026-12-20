import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import {
  type FetchQnetPage,
  type QnetRawItem,
  type Db,
  QNET_SOURCE_URL,
  createExamSession,
  getCertificationBySlug,
  latestSyncRun,
  listSessionsForCert,
  migrate,
  syncQnetSchedules,
} from '../src/index';

const TODAY = '2026-12-20';

// Copies of real 2026/2027 feed rows (see qnet.test.ts for the same rows).
const ENGINEER_3: QnetRawItem = {
  implYy: '2026',
  implSeq: '3',
  qualgbCd: 'T',
  description: '국가기술자격 기사 (2026년도 제3회)',
  docRegStartDt: '20260801',
  docRegEndDt: '20260802',
  docExamStartDt: '20260807',
  docExamEndDt: '20260901',
  docPassDt: '20260909',
  pracRegStartDt: '20260921',
  pracRegEndDt: '20261019',
  pracExamStartDt: '20261024',
  pracExamEndDt: '20261115',
  pracPassDt: '20261211',
};
const CRAFTSMAN_4_FIRST: QnetRawItem = {
  implYy: '2026',
  implSeq: '4',
  qualgbCd: 'T',
  description: '국가기술자격 산업기사 (2026년도 제4회)',
  docRegStartDt: '20260824',
  docRegEndDt: '20260827',
  docExamStartDt: '20260916',
  docExamEndDt: '20260921',
  docPassDt: '20261007',
  pracRegStartDt: '20261012',
  pracRegEndDt: '20261109',
  pracExamStartDt: '20261114',
  pracExamEndDt: '20261205',
  pracPassDt: '20261211',
};
const CRAFTSMAN_4_SECOND: QnetRawItem = { ...CRAFTSMAN_4_FIRST, docRegStartDt: '20260910', docRegEndDt: '20260911' };
const CRAFTSMAN_35: QnetRawItem = {
  implYy: '2026',
  implSeq: '35',
  qualgbCd: 'T',
  description: '국가기술자격 산업기사 (2026년도 제35회)',
  docRegStartDt: '20261103',
  docRegEndDt: '20261104',
  docExamStartDt: '20261109',
  docExamEndDt: '20261113',
  docPassDt: '20261109',
  pracRegStartDt: '',
  pracRegEndDt: '',
  pracExamStartDt: '',
  pracExamEndDt: '',
  pracPassDt: '',
};
const TECHNICIAN_141: QnetRawItem = {
  implYy: '2027',
  implSeq: '141',
  qualgbCd: 'T',
  description: '국가기술자격 기술사 (2027년도 제141회)',
  docRegStartDt: '20270101',
  docRegEndDt: '20270110',
  docExamStartDt: '20270201',
  docExamEndDt: '20270301',
  docPassDt: '20270310',
};
const PROFESSIONAL_26: QnetRawItem = {
  implYy: '2026',
  implSeq: '26',
  qualgbCd: 'S',
  description: '전문자격 (2026년도 26회 필기)',
  docRegStartDt: '20260914',
  docRegEndDt: '20261030',
  docExamStartDt: '20261107',
  docExamEndDt: '20261107',
  docPassDt: '20261202',
};

/** A fake feed: pages of `numOfRows` items per year, as the real API pages them. */
function fakeFeed(byYear: Record<number, QnetRawItem[]>, calls: { implYy: number; pageNo: number }[] = []): FetchQnetPage {
  return async ({ implYy, pageNo, numOfRows }) => {
    calls.push({ implYy, pageNo });
    const all = byYear[implYy] ?? [];
    const start = (pageNo - 1) * numOfRows;
    return { items: all.slice(start, start + numOfRows), totalCount: all.length };
  };
}

const BASE_FEED: Record<number, QnetRawItem[]> = {
  2026: [ENGINEER_3, CRAFTSMAN_4_FIRST, CRAFTSMAN_4_SECOND, CRAFTSMAN_35, PROFESSIONAL_26],
  2027: [TECHNICIAN_141],
};

describe('TC-SYNC-04 official schedule sync', () => {
  let db: Db;
  let engineerId = 0;
  let industrialId = 0;

  beforeEach(async () => {
    db = await createTestDb();
    engineerId = (await getCertificationBySlug(db, 'info-processing-engineer'))!.id;
    industrialId = (await getCertificationBySlug(db, 'info-processing-industrial-engineer'))!.id;
  });

  async function allSessions() {
    return (await listSessionsForCert(db, engineerId)).concat(await listSessionsForCert(db, industrialId));
  }

  it('inserts the regular rounds of the two years, with source, URL, checked_at and the extra window', async () => {
    const calls: { implYy: number; pageNo: number }[] = [];
    const r = await syncQnetSchedules(db, { fetchPage: fakeFeed(BASE_FEED, calls), today: TODAY });

    expect(r).toMatchObject({ ok: true, years: [2026, 2027], fetched: 6, parsed: 5, mapped: 4, inserted: 4, updated: 0 });
    expect(calls.map((c) => `${c.implYy}/${c.pageNo}`)).toEqual(['2026/1', '2027/1']);

    const eng = await listSessionsForCert(db, engineerId);
    expect(eng).toHaveLength(2);
    expect(eng.find((s) => s.stage === 'written')).toMatchObject({
      year: 2026,
      round: 3,
      regStart: '2026-08-01',
      regEnd: '2026-08-02',
      examStart: '2026-08-07',
      resultDate: '2026-09-09',
      source: 'qnet',
      sourceUrl: QNET_SOURCE_URL,
      checkedAt: TODAY,
      extraRegWindows: [],
    });

    const industrial = await listSessionsForCert(db, industrialId);
    const written4 = industrial.find((s) => s.round === 4 && s.stage === 'written')!;
    expect(written4.regStart).toBe('2026-08-24');
    expect(written4.extraRegWindows).toEqual([{ start: '2026-09-10', end: '2026-09-11' }]);
  });

  it('a second run with the same feed inserts and updates nothing', async () => {
    await syncQnetSchedules(db, { fetchPage: fakeFeed(BASE_FEED), today: TODAY });
    const again = await syncQnetSchedules(db, { fetchPage: fakeFeed(BASE_FEED), today: '2026-12-21' });
    expect(again).toMatchObject({ ok: true, inserted: 0, updated: 0, unchanged: 4, missing: 0 });
    // checked_at moves to the day of the check, even when nothing changed
    expect((await allSessions()).every((s) => s.checkedAt === '2026-12-21')).toBe(true);
  });

  it('updates a row whose registration end changed, and counts it', async () => {
    await syncQnetSchedules(db, { fetchPage: fakeFeed(BASE_FEED), today: TODAY });
    const changed = { ...ENGINEER_3, docRegEndDt: '20260805' };
    const r = await syncQnetSchedules(db, {
      fetchPage: fakeFeed({ ...BASE_FEED, 2026: [changed, CRAFTSMAN_4_FIRST, CRAFTSMAN_4_SECOND, CRAFTSMAN_35] }),
      today: TODAY,
    });
    expect(r).toMatchObject({ ok: true, inserted: 0, updated: 1, unchanged: 3 });
    const written = (await listSessionsForCert(db, engineerId)).find((s) => s.stage === 'written')!;
    expect(written.regEnd).toBe('2026-08-05');
  });

  it('never changes a manual row, even when the feed has the same round', async () => {
    await createExamSession(
      db,
      engineerId,
      {
        year: 2026,
        round: 3,
        stage: 'written',
        regStart: '2026-07-01',
        regEnd: '2026-07-31',
        examStart: '2026-08-07',
        examEnd: '2026-09-01',
        resultDate: null,
        source: 'manual',
        sourceUrl: 'https://www.q-net.or.kr/manual-check',
      },
      TODAY,
    );
    const r = await syncQnetSchedules(db, { fetchPage: fakeFeed(BASE_FEED), today: TODAY });
    expect(r).toMatchObject({ ok: true, skippedManual: 1, inserted: 3 });

    const written = (await listSessionsForCert(db, engineerId)).find((s) => s.year === 2026 && s.round === 3 && s.stage === 'written')!;
    expect(written).toMatchObject({
      source: 'manual',
      regStart: '2026-07-01',
      regEnd: '2026-07-31',
      sourceUrl: 'https://www.q-net.or.kr/manual-check',
    });
  });

  it('keeps rows the feed no longer reports and counts them as missing', async () => {
    await syncQnetSchedules(db, { fetchPage: fakeFeed(BASE_FEED), today: TODAY });
    const before = (await allSessions()).length;
    const r = await syncQnetSchedules(db, {
      fetchPage: fakeFeed({ ...BASE_FEED, 2026: [ENGINEER_3, CRAFTSMAN_35] }),
      today: TODAY,
    });
    expect(r).toMatchObject({ ok: true, missing: 2 });
    expect(await allSessions()).toHaveLength(before);
  });

  it('reads every page of a year until the total is reached', async () => {
    const many: QnetRawItem[] = Array.from({ length: 120 }, (_, i) => ({
      ...CRAFTSMAN_35,
      implSeq: String(200 + i),
      description: `국가기술자격 산업기사 (2026년도 제${200 + i}회)`,
    }));
    const calls: { implYy: number; pageNo: number }[] = [];
    const r = await syncQnetSchedules(db, { fetchPage: fakeFeed({ 2026: many }, calls), today: TODAY });
    expect(r.fetched).toBe(120);
    expect(calls.filter((c) => c.implYy === 2026).map((c) => c.pageNo)).toEqual([1, 2, 3]);
    // 상시 rounds are not regular: nothing is written, but the run still succeeds.
    expect(r).toMatchObject({ ok: true, mapped: 0, inserted: 0 });
  });

  it('a round with two different exam schedules is not written and is counted as a conflict', async () => {
    const otherSchedule: QnetRawItem = {
      ...CRAFTSMAN_4_FIRST,
      docRegStartDt: '20260127',
      docRegEndDt: '20260128',
      docExamStartDt: '20260202',
      docExamEndDt: '20260206',
      docPassDt: '20260202',
      pracRegStartDt: '20260219',
      pracRegEndDt: '20260220',
      pracExamStartDt: '20260303',
      pracExamEndDt: '20260313',
      pracPassDt: '20260319',
    };
    const r = await syncQnetSchedules(db, {
      fetchPage: fakeFeed({ 2026: [CRAFTSMAN_4_FIRST, otherSchedule, ENGINEER_3] }),
      today: TODAY,
    });
    expect(r).toMatchObject({ ok: true, conflicts: 2, inserted: 2 });
    const industrial = await listSessionsForCert(db, industrialId);
    expect(industrial).toEqual([]);
    expect(await listSessionsForCert(db, engineerId)).toHaveLength(2);
  });

  it('a failed fetch records ok=0 with the error and leaves the sessions unchanged', async () => {
    await syncQnetSchedules(db, { fetchPage: fakeFeed(BASE_FEED), today: TODAY });
    const before = JSON.stringify(await allSessions());

    const failing: FetchQnetPage = async (args) => {
      if (args.implYy === 2027) throw new Error('큐넷 응답 시간 초과');
      return fakeFeed({ 2026: [CRAFTSMAN_4_FIRST, ENGINEER_3] })(args);
    };
    const r = await syncQnetSchedules(db, { fetchPage: failing, today: TODAY });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('큐넷 응답 시간 초과');
    expect(r).toMatchObject({ inserted: 0, updated: 0 });

    expect(JSON.stringify(await allSessions())).toBe(before);
    const run = await latestSyncRun(db);
    expect(run).toMatchObject({ source: 'qnet', ok: 0, error: '큐넷 응답 시간 초과' });
    expect(run!.finished_at).not.toBeNull();
  });

  it('an empty feed is a failure, not a silent no-op', async () => {
    const r = await syncQnetSchedules(db, { fetchPage: fakeFeed({}), today: TODAY });
    expect(r).toMatchObject({ ok: false, error: '큐넷 응답에 일정이 없습니다.' });
    expect(await latestSyncRun(db)).toMatchObject({ ok: 0 });
  });

  it('records each run in sync_runs with the counts of the latest one', async () => {
    await syncQnetSchedules(db, { fetchPage: fakeFeed(BASE_FEED), today: TODAY });
    await syncQnetSchedules(db, { fetchPage: fakeFeed(BASE_FEED), today: TODAY });
    const runs = await db.execute('SELECT COUNT(*) AS n FROM sync_runs');
    expect(Number(runs.rows[0].n)).toBe(2);
    expect(await latestSyncRun(db)).toMatchObject({ ok: 1, inserted: 0, updated: 0, error: null });
  });

  it('the qnet-sync migration step backfills the grade keys only where they are NULL', async () => {
    // Simulate a database from before the step: keys cleared, admin value on one row, step marked as not applied.
    await db.execute("UPDATE certifications SET source_code = NULL WHERE slug LIKE 'info-processing%'");
    await db.execute(
      "UPDATE certifications SET source_code = 'ADMIN:X' WHERE slug = 'info-processing-craftsman'",
    );
    const last = await db.execute('SELECT MAX(version) AS v FROM _migrations');
    await db.execute({ sql: 'DELETE FROM _migrations WHERE version = ?', args: [Number(last.rows[0].v)] });

    await migrate(db);
    const eng = await getCertificationBySlug(db, 'info-processing-engineer');
    const ind = await getCertificationBySlug(db, 'info-processing-industrial-engineer');
    const craft = await getCertificationBySlug(db, 'info-processing-craftsman');
    expect(eng!.sourceCode).toBe('T:기사');
    expect(ind!.sourceCode).toBe('T:산업기사');
    expect(craft!.sourceCode).toBe('ADMIN:X');
  });
});
