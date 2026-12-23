import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  type Db,
  type QnetRawItem,
  copyYearAsDrafts,
  createExamSession,
  createGoal,
  getCertificationBySlug,
  listGoals,
  listSessionsForCert,
  predictedKey,
  syncQnetSchedules,
} from '../src/index';

// The sync links goals that wait for a predicted round, and adopts an admin draft the feed now reports.
// Clock: 2026-07-20. The 2025 written round 3 (exam 2025-08-07) predicts 2026 round 3 for 2026-08-06; the real feed says
// 2026-08-07 (ENGINEER_3 below, a copy of the Q-Net row used in sync.test.ts).
const TODAY = '2026-07-20';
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

const feed = async ({ implYy, pageNo }: { implYy: number; pageNo: number }) => ({
  items: implYy === 2026 && pageNo === 1 ? [ENGINEER_3] : [],
  totalCount: implYy === 2026 ? 1 : 0,
});

let db: Db;
let engId = 0;
let uid = '';

describe('TC-CORE-34 sync and predicted rounds', () => {
  beforeEach(async () => {
    db = await createTestDb();
    engId = (await getCertificationBySlug(db, 'info-processing-engineer'))!.id;
    uid = await createTestUser(db, 'sync-pred@test.dev');
    await createExamSession(
      db,
      engId,
      {
        year: 2025, round: 3, stage: 'written', regStart: '2025-07-01', regEnd: '2025-07-03', examStart: '2025-08-07',
        examEnd: '2025-08-07', resultDate: null, source: 'manual', sourceUrl: 'https://www.q-net.or.kr/x',
      },
      TODAY,
    );
  });

  it('a sync that publishes the round links the waiting goal and stores the date change', async () => {
    const { goal } = await createGoal(
      db,
      uid,
      { certSlug: 'info-processing-engineer', predictedKey: predictedKey(engId, 2026, 3, 'written'), createStudySpace: false },
      TODAY,
    );
    expect(goal.targetDate).toBe('2026-08-06');

    const r = await syncQnetSchedules(db, { fetchPage: feed, today: TODAY });
    expect(r.ok).toBe(true);
    const [view] = await listGoals(db, uid, TODAY);
    expect(view.id).toBe(goal.id);
    expect(view.sessionId).not.toBeNull();
    expect(view.targetDate).toBe('2026-08-07');
    expect(view.dateChangeNotice).toMatchObject({ from: '2026-08-06', to: '2026-08-07' });
  });

  it('a sync adopts an admin draft of the same round (the official row replaces it)', async () => {
    await createGoal(db, uid, { certSlug: 'info-processing-engineer', predictedKey: predictedKey(engId, 2026, 3, 'written'), createStudySpace: false }, TODAY);
    const copied = await copyYearAsDrafts(db, engId, 2026);
    expect(copied.created).toBe(1);
    expect(copied.sessions[0].isDraft).toBe(true);

    const r = await syncQnetSchedules(db, { fetchPage: feed, today: TODAY });
    expect(r.ok).toBe(true);
    expect(r.updated).toBe(1);
    const row = (await listSessionsForCert(db, engId)).find((s) => s.year === 2026 && s.round === 3 && s.stage === 'written')!;
    expect(row.isDraft).toBe(false);
    expect(row.source).toBe('qnet');
    expect(row.examStart).toBe('2026-08-07');
  });

  it('a second sync changes nothing and the goal stays linked', async () => {
    await createGoal(db, uid, { certSlug: 'info-processing-engineer', predictedKey: predictedKey(engId, 2026, 3, 'written'), createStudySpace: false }, TODAY);
    await syncQnetSchedules(db, { fetchPage: feed, today: TODAY });
    const again = await syncQnetSchedules(db, { fetchPage: feed, today: TODAY });
    expect(again.inserted + again.updated).toBe(0);
    const [view] = await listGoals(db, uid, TODAY);
    expect(view.dateChangeNotice?.to).toBe('2026-08-07');
  });
});
