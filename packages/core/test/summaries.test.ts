import { describe, it, expect, beforeEach } from 'vitest';
import { openDb, createExam, saveSummary, getSummary, listSummaries, type Db } from '../src/index';

describe('TC-CORE-10 summaries', () => {
  let db: Db;
  let examId: number;
  beforeEach(() => {
    db = openDb(':memory:');
    examId = createExam(db, { name: '시험' }).id;
  });

  it('saves, gets and lists summaries for an exam', () => {
    const md = '# 정규화\n\n- 1NF\n- 2NF\n\n| 단계 | 조건 |\n|---|---|\n| 3NF | 이행 종속 제거 |';
    const s = saveSummary(db, examId, { title: '정규화 요약', markdown: md });
    expect(s.id).toBeGreaterThan(0);
    expect(s.examId).toBe(examId);
    expect(s.markdown).toBe(md);
    expect(getSummary(db, s.id)).toEqual(s);
    expect(getSummary(db, 4242)).toBeNull();

    const s2 = saveSummary(db, examId, { title: '두번째', markdown: '# 2' });
    expect(listSummaries(db, examId).map((x) => x.id)).toEqual([s2.id, s.id]);
    expect(listSummaries(db, examId + 100)).toEqual([]);
  });

  it('rejects an empty title or markdown', () => {
    expect(() => saveSummary(db, examId, { title: '', markdown: 'x' })).toThrow();
    expect(() => saveSummary(db, examId, { title: 't', markdown: '  ' })).toThrow();
  });
});
