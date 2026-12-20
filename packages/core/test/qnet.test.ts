import { describe, it, expect } from 'vitest';
import {
  type QnetRawItem,
  mapToSessions,
  mergeQnetDuplicates,
  parseQnetItem,
  toIsoDate,
} from '../src/index';

// Hand-written items that copy the real 2026 feed rows (descriptions and dates as the API returns them).
const ENGINEER_3: QnetRawItem = {
  implYy: '2026',
  implSeq: '3',
  qualgbCd: 'T',
  qualgbNm: '국가기술자격',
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

// The same round published with an earlier registration window: a second entry for 제3회.
const ENGINEER_3_EARLY_WINDOW: QnetRawItem = { ...ENGINEER_3, docRegStartDt: '20260720', docRegEndDt: '20260723' };

const CRAFTSMAN_4_FIRST: QnetRawItem = {
  implYy: '2026',
  implSeq: '4',
  qualgbCd: 'T',
  description: '국가기술자격 기능사 (2026년도 제4회)',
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

// 제4회 again, with a later registration window (추가 접수). Exam dates are the same as the first entry.
const CRAFTSMAN_4_SECOND: QnetRawItem = { ...CRAFTSMAN_4_FIRST, docRegStartDt: '20260910', docRegEndDt: '20260911' };

// 상시 rounds (written only) and a round 0.
const CRAFTSMAN_35: QnetRawItem = {
  implYy: '2026',
  implSeq: '35',
  qualgbCd: 'T',
  description: '국가기술자격 기능사 (2026년도 제35회)',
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
const CRAFTSMAN_101: QnetRawItem = {
  implYy: '2026',
  implSeq: '101',
  qualgbCd: 'T',
  description: '국가기술자격 기능사 (2026년도 제101회)',
  docRegStartDt: '',
  docRegEndDt: '',
  docExamStartDt: '',
  docExamEndDt: '',
  docPassDt: '',
  pracRegStartDt: '20260123',
  pracRegEndDt: '20260123',
  pracExamStartDt: '20260202',
  pracExamEndDt: '20260210',
  pracPassDt: '20260219',
};
const CRAFTSMAN_0: QnetRawItem = {
  ...CRAFTSMAN_35,
  implSeq: '0',
  description: '국가기술자격 기능사 (2026년도 제0회)',
  docRegStartDt: '20260511',
  docRegEndDt: '20260514',
  docExamStartDt: '20260613',
  docExamEndDt: '20260624',
  docPassDt: '20260710',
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

// Not 국가기술자격: ignored everywhere.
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
const BATCH_W: QnetRawItem = { ...PROFESSIONAL_26, qualgbCd: 'W', description: '2026년 정기 일학습병행자격 3회' };

describe('TC-SYNC-01 parsing one Q-Net item', () => {
  it('reads grade, year, round and both stages of a 기사 round', () => {
    const p = parseQnetItem(ENGINEER_3)!;
    expect(p).toMatchObject({ grade: '기사', year: 2026, round: 3, regular: true });
    expect(p.stages).toEqual([
      {
        stage: 'written',
        regStart: '2026-08-01',
        regEnd: '2026-08-02',
        examStart: '2026-08-07',
        examEnd: '2026-09-01',
        resultDate: '2026-09-09',
      },
      {
        stage: 'practical',
        regStart: '2026-09-21',
        regEnd: '2026-10-19',
        examStart: '2026-10-24',
        examEnd: '2026-11-15',
        resultDate: '2026-12-11',
      },
    ]);
  });

  it('includes only the stages that have an exam start date (written-only 상시 round)', () => {
    const p = parseQnetItem(CRAFTSMAN_35)!;
    expect(p.regular).toBe(false);
    expect(p.stages.map((s) => s.stage)).toEqual(['written']);
  });

  it('a practical-only round keeps only the practical stage, with the reg window', () => {
    const p = parseQnetItem(CRAFTSMAN_101)!;
    expect(p.regular).toBe(false);
    expect(p.stages).toHaveLength(1);
    expect(p.stages[0]).toMatchObject({ stage: 'practical', regStart: '2026-01-23', examStart: '2026-02-02' });
  });

  it('round 0 is not regular; 기술사 keeps its grade name', () => {
    expect(parseQnetItem(CRAFTSMAN_0)).toMatchObject({ grade: '기능사', round: 0, regular: false });
    expect(parseQnetItem(TECHNICIAN_141)).toMatchObject({ grade: '기술사', year: 2027, round: 141, regular: false });
  });

  it('returns null for non-T codes, unreadable descriptions and rows without a usable exam date', () => {
    expect(parseQnetItem(PROFESSIONAL_26)).toBeNull();
    expect(parseQnetItem(BATCH_W)).toBeNull();
    expect(parseQnetItem({ ...ENGINEER_3, description: '기사 시험' })).toBeNull();
    expect(parseQnetItem({ ...ENGINEER_3, docExamStartDt: '20260230', pracExamStartDt: '' })).toBeNull();
    expect(parseQnetItem(null)).toBeNull();
  });

  it('turns impossible or malformed dates into null instead of guessing', () => {
    expect(toIsoDate('20260801')).toBe('2026-08-01');
    expect(toIsoDate('20260230')).toBeNull();
    expect(toIsoDate('2026-08-01')).toBeNull();
    expect(toIsoDate('')).toBeNull();
    expect(toIsoDate(undefined)).toBeNull();
    const p = parseQnetItem({ ...ENGINEER_3, docPassDt: '' })!;
    expect(p.stages[0].resultDate).toBeNull();
  });
});

describe('TC-SYNC-02 merging duplicate rounds', () => {
  it('keeps the earliest registration window and lists the later one as 추가 접수', () => {
    const merged = mergeQnetDuplicates([parseQnetItem(CRAFTSMAN_4_FIRST)!, parseQnetItem(CRAFTSMAN_4_SECOND)!]);
    expect(merged).toHaveLength(1);
    const written = merged[0].stages.find((s) => s.stage === 'written')!;
    expect(written.regStart).toBe('2026-08-24');
    expect(written.regEnd).toBe('2026-08-27');
    expect(written.extraRegWindows).toEqual([{ start: '2026-09-10', end: '2026-09-11' }]);
    expect(written.examStart).toBe('2026-09-16');
    expect(written.resultDate).toBe('2026-10-07');
    // Practical dates are identical in both entries: no extra window.
    expect(merged[0].stages.find((s) => s.stage === 'practical')!.extraRegWindows).toEqual([]);
  });

  it('when the second entry has the earlier window, that one becomes the main window', () => {
    const merged = mergeQnetDuplicates([parseQnetItem(ENGINEER_3)!, parseQnetItem(ENGINEER_3_EARLY_WINDOW)!]);
    const written = merged[0].stages.find((s) => s.stage === 'written')!;
    expect(written.regStart).toBe('2026-07-20');
    expect(written.regEnd).toBe('2026-07-23');
    expect(written.extraRegWindows).toEqual([{ start: '2026-08-01', end: '2026-08-02' }]);
  });

  it('exact duplicates do not produce extra windows', () => {
    const merged = mergeQnetDuplicates([parseQnetItem(ENGINEER_3)!, parseQnetItem(ENGINEER_3)!]);
    expect(merged[0].stages.every((s) => s.extraRegWindows.length === 0)).toBe(true);
  });

  it('a stage whose duplicates disagree on the exam start is left out and reported, never mixed', () => {
    // Same round, but a different exam schedule (the feed has this for 기능사 제4회: Feb–Mar and Aug–Dec).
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
    const merged = mergeQnetDuplicates([parseQnetItem(CRAFTSMAN_4_FIRST)!, parseQnetItem(otherSchedule)!]);
    expect(merged[0].stages).toEqual([]);
    expect(merged[0].conflicts).toEqual([
      { stage: 'written', examStarts: ['2026-02-02', '2026-09-16'] },
      { stage: 'practical', examStarts: ['2026-03-03', '2026-11-14'] },
    ]);
    expect(mapToSessions(merged, new Map([['T:기능사', 3]]))).toEqual([]);
  });

  it('keeps rounds apart by grade, year and round', () => {
    const merged = mergeQnetDuplicates(
      [ENGINEER_3, CRAFTSMAN_4_FIRST, CRAFTSMAN_35, TECHNICIAN_141].map((i) => parseQnetItem(i)!),
    );
    expect(merged.map((m) => `${m.grade}${m.year}-${m.round}`)).toEqual(['기사2026-3', '기능사2026-4', '기능사2026-35', '기술사2027-141']);
  });
});

describe('TC-SYNC-03 mapping rounds to certifications', () => {
  const certs = new Map<string, number>([
    ['T:기사', 1],
    ['T:산업기사', 2],
    ['T:기능사', 3],
  ]);

  it('maps only regular rounds of grades that have a certification', () => {
    const merged = mergeQnetDuplicates(
      [ENGINEER_3, CRAFTSMAN_4_FIRST, CRAFTSMAN_4_SECOND, CRAFTSMAN_35, CRAFTSMAN_0, TECHNICIAN_141].map((i) =>
        parseQnetItem(i)!,
      ),
    );
    const values = mapToSessions(merged, certs);
    // 기사 3회 and 기능사 4회 (two stages each). 기능사 35 (상시), 0 and 기술사 are dropped.
    expect(values.map((v) => `${v.certId}:${v.round}:${v.stage}`)).toEqual([
      '1:3:written',
      '1:3:practical',
      '3:4:written',
      '3:4:practical',
    ]);
    expect(values[2]).toMatchObject({
      certId: 3,
      year: 2026,
      round: 4,
      regStart: '2026-08-24',
      regEnd: '2026-08-27',
      examStart: '2026-09-16',
      resultDate: '2026-10-07',
      extraRegWindows: [{ start: '2026-09-10', end: '2026-09-11' }],
    });
  });

  it('a 산업기사 round maps to the 산업기사 certification only', () => {
    const industrial = { ...ENGINEER_3, description: '국가기술자격 산업기사 (2026년도 제2회)' };
    const values = mapToSessions(mergeQnetDuplicates([parseQnetItem(industrial)!]), certs);
    expect(values.every((v) => v.certId === 2)).toBe(true);
    expect(values).toHaveLength(2);
  });

  it('without a matching certification nothing is mapped', () => {
    expect(mapToSessions(mergeQnetDuplicates([parseQnetItem(ENGINEER_3)!]), new Map())).toEqual([]);
  });
});
