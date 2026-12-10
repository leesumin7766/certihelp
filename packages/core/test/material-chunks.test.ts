import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createExam, addMaterial, getMaterialChunks, type Db } from '../src/index';

const DOC_1 = '정규화는 이상현상을 제거하기 위해 릴레이션을 분해하는 과정이다.\n\n제3정규형은 이행적 함수 종속을 제거한 상태이다.';
const DOC_2 = 'SQL의 SELECT 문은 조회에 사용된다.';

describe('TC-CORE-06 getMaterialChunks', () => {
  let db: Db;
  let examA: number;
  let examB: number;
  beforeEach(async () => {
    db = await createTestDb();
    examA = (await createExam(db, { name: 'A' })).id;
    examB = (await createExam(db, { name: 'B' })).id;
    await addMaterial(db, examA, '정규화 자료', DOC_1);
    await addMaterial(db, examA, 'SQL 자료', DOC_2);
    await addMaterial(db, examB, '다른 시험 자료', '이행적 함수 종속은 다른 시험의 내용이다.');
  });

  it('without a query returns full chunk content for every chunk of this exam, in material then sequence order', async () => {
    const chunks = await getMaterialChunks(db, examA);
    // Short paragraphs are packed into one chunk, so each material here is a single chunk.
    expect(chunks.map((c) => c.title)).toEqual(['정규화 자료', 'SQL 자료']);
    expect(chunks[0].content).toBe(DOC_1);
    expect(chunks[1].content).toBe(DOC_2);
    expect(chunks.every((c) => c.materialId > 0)).toBe(true);
  });

  it('a blank query behaves like no query', async () => {
    expect(await getMaterialChunks(db, examA, { query: '   ' })).toEqual(await getMaterialChunks(db, examA));
  });

  it('with a query (3+ chars, FTS) returns only matching chunks with full content', async () => {
    const chunks = await getMaterialChunks(db, examA, { query: '이행적 함수 종속' });
    expect(chunks).toHaveLength(1);
    expect(chunks[0].content).toBe(DOC_1);
  });

  it('with a short query (under 3 chars, LIKE fallback) returns matching chunks', async () => {
    const chunks = await getMaterialChunks(db, examA, { query: 'SQL' });
    expect(chunks.map((c) => c.title)).toEqual(['SQL 자료']);
    const short = await getMaterialChunks(db, examA, { query: '조회' });
    expect(short.map((c) => c.content)).toEqual([DOC_2]);
  });

  it('a query that matches nothing returns an empty array (the caller decides the fallback)', async () => {
    expect(await getMaterialChunks(db, examA, { query: '데이터베이스 구축' })).toEqual([]);
  });

  it('never returns chunks from another exam, with or without a query', async () => {
    expect((await getMaterialChunks(db, examA)).some((c) => c.title === '다른 시험 자료')).toBe(false);
    expect((await getMaterialChunks(db, examA, { query: '이행적 함수 종속' })).some((c) => c.title === '다른 시험 자료')).toBe(false);
    expect((await getMaterialChunks(db, examB)).map((c) => c.title)).toEqual(['다른 시험 자료']);
    expect(await getMaterialChunks(db, examB, { query: 'SQL' })).toEqual([]);
  });

  it('respects the limit', async () => {
    expect(await getMaterialChunks(db, examA, { limit: 2 })).toHaveLength(2);
  });

  it('returns no chunks for an exam without materials', async () => {
    const empty = (await createExam(db, { name: 'empty' })).id;
    expect(await getMaterialChunks(db, empty)).toEqual([]);
  });
});
