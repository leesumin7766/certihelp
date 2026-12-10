import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import { createExam, saveSummary, getSummary, listSummaries, type Db } from '../src/index';

let uid = '';

describe('TC-CORE-10 summaries', () => {
  let db: Db;
  let examId: number;
  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'owner@test.dev');
    examId = (await createExam(db, uid, { name: '시험' })).id;
  });

  it('saves, gets and lists summaries for an exam', async () => {
    const md = '# 정규화\n\n- 1NF\n- 2NF\n\n| 단계 | 조건 |\n|---|---|\n| 3NF | 이행 종속 제거 |';
    const s = await saveSummary(db, uid, examId, { title: '정규화 요약', markdown: md });
    expect(s.id).toBeGreaterThan(0);
    expect(s.examId).toBe(examId);
    expect(s.markdown).toBe(md);
    expect(await getSummary(db, uid, s.id)).toEqual(s);
    expect(await getSummary(db, uid, 4242)).toBeNull();

    const s2 = await saveSummary(db, uid, examId, { title: '두번째', markdown: '# 2' });
    expect((await listSummaries(db, uid, examId)).map((x) => x.id)).toEqual([s2.id, s.id]);
    await expect(listSummaries(db, uid, examId + 100)).rejects.toThrow(/not found/);
  });

  it('rejects an empty title or markdown', async () => {
    await expect(saveSummary(db, uid, examId, { title: '', markdown: 'x' })).rejects.toThrow();
    await expect(saveSummary(db, uid, examId, { title: 't', markdown: '  ' })).rejects.toThrow();
  });
});
