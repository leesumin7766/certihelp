import { describe, it, expect, beforeEach } from 'vitest';
import { openDb, createExam, getExam, listExams, type Db } from '../src/index';

describe('TC-CORE-02 exams', () => {
  let db: Db;
  beforeEach(() => {
    db = openDb(':memory:');
  });

  it('creates, gets and lists exams with defaults', () => {
    const e = createExam(db, { name: '정보처리기사 필기', subjects: ['데이터베이스 구축'] });
    expect(e.id).toBeGreaterThan(0);
    expect(e.name).toBe('정보처리기사 필기');
    expect(e.subjects).toEqual(['데이터베이스 구축']);
    expect(e.timeLimitMin).toBe(60);
    expect(e.passScore).toBe(60);
    expect(e.description).toBeNull();

    expect(getExam(db, e.id)).toEqual(e);
    const e2 = createExam(db, { name: 'SQLD', description: '데이터 분석', timeLimitMin: 90, passScore: 70 });
    expect(listExams(db).map((x) => x.id)).toEqual([e.id, e2.id]);
    expect(e2.description).toBe('데이터 분석');
    expect(e2.timeLimitMin).toBe(90);
  });

  it('returns null for an unknown id', () => {
    expect(getExam(db, 9999)).toBeNull();
  });

  it('rejects invalid exam input', () => {
    expect(() => createExam(db, { name: '' })).toThrow();
    expect(() => createExam(db, { name: 'x'.repeat(101) })).toThrow();
    expect(() => createExam(db, { name: 'ok', passScore: 101 })).toThrow();
    expect(() => createExam(db, { name: 'ok', timeLimitMin: 0 })).toThrow();
  });
});
