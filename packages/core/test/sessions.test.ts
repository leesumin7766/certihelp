import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import {
  createExamSession,
  deleteExamSession,
  getCertificationBySlug,
  listOpenForRegistration,
  listScheduled,
  listSessionsForCert,
  listSessionsInRange,
  listUpcoming,
  listUpcomingRegistration,
  updateExamSession,
  type Db,
} from '../src/index';

const TODAY = '2026-12-20';
let db: Db;
let sqldId = 0;

const base = {
  year: 2027,
  round: 1,
  stage: 'single',
  regStart: '2026-12-10',
  regEnd: '2026-12-25',
  examStart: '2027-01-20',
  examEnd: '2027-01-20',
  resultDate: '2027-02-05',
  sourceUrl: 'https://www.dataq.or.kr/notice/1',
};

describe('TC-CORE-22 exam sessions', () => {
  beforeEach(async () => {
    db = await createTestDb();
    sqldId = (await getCertificationBySlug(db, 'sqld'))!.id;
  });

  it('creates a manual session with checked_at = today', async () => {
    const s = await createExamSession(db, sqldId, base, TODAY);
    expect(s).toMatchObject({ certId: sqldId, year: 2027, round: 1, stage: 'single', source: 'manual', checkedAt: TODAY });
    expect(s.regStart).toBe('2026-12-10');
    expect(await listSessionsForCert(db, sqldId)).toEqual([s]);
  });

  it('rejects dates that are out of order, naming both fields', async () => {
    await expect(createExamSession(db, sqldId, { ...base, regEnd: '2026-12-01' }, TODAY)).rejects.toThrow('접수 마감일');
    await expect(createExamSession(db, sqldId, { ...base, examEnd: '2027-01-10' }, TODAY)).rejects.toThrow('시험 종료일');
    await expect(createExamSession(db, sqldId, { ...base, resultDate: '2027-01-01' }, TODAY)).rejects.toThrow('합격 발표일');
  });

  it('allows missing registration dates and an empty end date', async () => {
    const s = await createExamSession(db, sqldId, { ...base, regStart: null, regEnd: null, examEnd: null }, TODAY);
    expect(s.regStart).toBeNull();
    expect(s.examEnd).toBeNull();
  });

  it('requires source_url for manual entries and a real date format', async () => {
    await expect(createExamSession(db, sqldId, { ...base, sourceUrl: '' }, TODAY)).rejects.toThrow('출처 URL');
    await expect(createExamSession(db, sqldId, { ...base, examStart: '2027-02-30' }, TODAY)).rejects.toThrow('시험일');
    await expect(createExamSession(db, sqldId, { ...base, sourceUrl: 'ftp://x' }, TODAY)).rejects.toThrow('http');
  });

  it('refuses a second session with the same year, round and stage', async () => {
    await createExamSession(db, sqldId, base, TODAY);
    await expect(createExamSession(db, sqldId, base, TODAY)).rejects.toThrow('이미 있습니다');
    // a different stage of the same round is a different session
    await expect(createExamSession(db, sqldId, { ...base, stage: 'written' }, TODAY)).resolves.toBeDefined();
  });

  it('refuses an unknown certification', async () => {
    await expect(createExamSession(db, 99999, base, TODAY)).rejects.toThrow('자격증을 찾을 수 없습니다');
  });

  it('updates and deletes a session; unknown ids give null / false', async () => {
    const s = await createExamSession(db, sqldId, base, TODAY);
    const u = await updateExamSession(db, s.id, { ...base, round: 2 }, '2026-12-21');
    expect(u).toMatchObject({ round: 2, checkedAt: '2026-12-21' });
    expect(await updateExamSession(db, 9999, base, TODAY)).toBeNull();
    expect(await deleteExamSession(db, s.id)).toBe(true);
    expect(await deleteExamSession(db, s.id)).toBe(false);
  });

  it('open-for-registration lists only sessions whose window contains today, closing soonest first', async () => {
    const later = await createExamSession(db, sqldId, { ...base, round: 2, regEnd: '2027-01-05' }, TODAY);
    const sooner = await createExamSession(db, sqldId, { ...base, round: 3, regEnd: '2026-12-22' }, TODAY);
    await createExamSession(db, sqldId, { ...base, round: 4, regStart: '2027-01-02', regEnd: '2027-01-10' }, TODAY); // upcoming
    await createExamSession(db, sqldId, { ...base, round: 5, regStart: '2026-11-01', regEnd: '2026-12-19' }, TODAY); // closed
    const open = await listOpenForRegistration(db, TODAY);
    expect(open.map((s) => s.id)).toEqual([sooner.id, later.id]);
    expect(open.every((s) => s.regStatus === 'open')).toBe(true);
  });

  it('upcoming-registration lists sessions starting within 30 days, not later ones', async () => {
    const soon = await createExamSession(db, sqldId, { ...base, round: 2, regStart: '2027-01-05', regEnd: '2027-01-15', examStart: '2027-02-01', examEnd: '2027-02-01', resultDate: '2027-02-20' }, TODAY);
    await createExamSession(db, sqldId, { ...base, round: 3, regStart: '2027-03-01', regEnd: '2027-03-10', examStart: '2027-04-01', examEnd: '2027-04-01', resultDate: '2027-04-20' }, TODAY);
    const upcoming = await listUpcomingRegistration(db, TODAY, 30);
    expect(upcoming.map((s) => s.id)).toEqual([soon.id]);
    expect(upcoming[0].regStatus).toBe('upcoming');
    // 2027-01-19 is exactly 30 days after today: included
    await createExamSession(db, sqldId, { ...base, round: 4, regStart: '2027-01-19', regEnd: '2027-01-25', examStart: '2027-02-01', examEnd: '2027-02-01', resultDate: '2027-02-20' }, TODAY);
    expect((await listUpcomingRegistration(db, TODAY, 30)).map((s) => s.round)).toEqual([2, 4]);
  });

  it('schedule lists keep sessions that ended within 30 days (regStatus ended) and filter by cert and status', async () => {
    const ended = await createExamSession(db, sqldId, { ...base, round: 6, regStart: '2026-10-01', regEnd: '2026-10-10', examStart: '2026-12-12', examEnd: '2026-12-12', resultDate: '2027-01-05' }, TODAY);
    const open = await createExamSession(db, sqldId, { ...base, round: 7 }, TODAY);
    const all = await listScheduled(db, TODAY);
    expect(all.find((s) => s.id === ended.id)?.regStatus).toBe('ended');
    expect(all.find((s) => s.id === open.id)?.cert.slug).toBe('sqld');
    expect((await listScheduled(db, TODAY, { regStatus: 'ended' })).map((s) => s.id)).toEqual([ended.id]);
    expect((await listScheduled(db, TODAY, { certSlug: 'adsp' })).length).toBe(0);
    // Sessions that ended more than 30 days ago are not listed
    expect((await listScheduled(db, '2027-03-01')).find((s) => s.id === ended.id)).toBeUndefined();
  });

  it('upcoming (certification page) hides ended sessions', async () => {
    await createExamSession(db, sqldId, { ...base, round: 6, regStart: '2026-10-01', regEnd: '2026-10-10', examStart: '2026-12-12', examEnd: '2026-12-12', resultDate: '2027-01-05' }, TODAY);
    const open = await createExamSession(db, sqldId, { ...base, round: 7 }, TODAY);
    expect((await listUpcoming(db, TODAY, { certSlug: 'sqld' })).map((s) => s.id)).toEqual([open.id]);
  });
});

describe('TC-CORE-22b sessions in a calendar range', () => {
  beforeEach(async () => {
    db = await createTestDb();
    sqldId = (await getCertificationBySlug(db, 'sqld'))!.id;
  });

  it('includes past sessions whose dates touch the range and leaves out the others', async () => {
    // Ended long before TODAY: listScheduled hides it, the calendar range must still show it.
    await createExamSession(
      db,
      sqldId,
      { ...base, year: 2026, round: 3, regStart: '2026-07-20', regEnd: '2026-07-23', examStart: '2026-08-07', examEnd: '2026-09-01', resultDate: '2026-09-09' },
      TODAY,
    );
    await createExamSession(db, sqldId, base, TODAY);
    expect((await listScheduled(db, TODAY)).map((s) => s.round)).toEqual([1]);

    const sep = await listSessionsInRange(db, TODAY, '2026-08-30', '2026-10-03');
    expect(sep.map((s) => s.round)).toEqual([3]);
    expect(sep[0].regStatus).toBe('ended');
    // Only the result date (2026-09-09) falls in a range that starts after the exam ended.
    expect((await listSessionsInRange(db, TODAY, '2026-09-05', '2026-09-10')).map((s) => s.round)).toEqual([3]);
    // Nothing of either session in October.
    expect(await listSessionsInRange(db, TODAY, '2026-10-01', '2026-10-31')).toEqual([]);
    // December holds the registration of round 1.
    expect((await listSessionsInRange(db, TODAY, '2026-11-29', '2027-01-02')).map((s) => s.round)).toEqual([1]);
  });
});
