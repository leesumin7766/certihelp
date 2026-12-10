import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import { createExam, getExam, listExams, type Db } from '../src/index';

let uid = '';

describe('TC-CORE-02 exams', () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'owner@test.dev');
  });

  it('creates, gets and lists exams with defaults', async () => {
    const e = await createExam(db, uid, { name: '정보처리기사 필기', subjects: ['데이터베이스 구축'] });
    expect(e.id).toBeGreaterThan(0);
    expect(e.name).toBe('정보처리기사 필기');
    expect(e.subjects).toEqual(['데이터베이스 구축']);
    expect(e.timeLimitMin).toBe(60);
    expect(e.passScore).toBe(60);
    expect(e.description).toBeNull();

    expect(await getExam(db, uid, e.id)).toEqual(e);
    const e2 = await createExam(db, uid, { name: 'SQLD', description: '데이터 분석', timeLimitMin: 90, passScore: 70 });
    expect((await listExams(db, uid)).map((x) => x.id)).toEqual([e.id, e2.id]);
    expect(e2.description).toBe('데이터 분석');
    expect(e2.timeLimitMin).toBe(90);
  });

  it('returns null for an unknown id', async () => {
    expect(await getExam(db, uid, 9999)).toBeNull();
  });

  it('rejects invalid exam input', async () => {
    await expect(createExam(db, uid, { name: '' })).rejects.toThrow();
    await expect(createExam(db, uid, { name: 'x'.repeat(101) })).rejects.toThrow();
    await expect(createExam(db, uid, { name: 'ok', passScore: 101 })).rejects.toThrow();
    await expect(createExam(db, uid, { name: 'ok', timeLimitMin: 0 })).rejects.toThrow();
  });
});
