import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import { createExam, addMaterial, searchMaterials, listMaterials, type Db } from '../src/index';
import { chunkText } from '../src/repo/materials';

let uid = '';

const KOREAN_DOC = [
  '제1장 관계형 데이터베이스',
  '관계 데이터 모델은 릴레이션으로 데이터를 표현한다.',
  '데이터 정규화는 중복을 줄이고 이상 현상을 제거하기 위해 수행한다. 정규화 단계는 1NF, 2NF, 3NF 순이다.',
  '',
  '제2장 SQL 기초',
  'SELECT 문은 조회에 사용되며 WHERE 절로 조건을 지정한다.',
].join('\n');

describe('TC-CORE-06 materials', () => {
  let db: Db;
  let examA: number;
  let examB: number;
  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'owner@test.dev');
    examA = (await createExam(db, uid, { name: 'A' })).id;
    examB = (await createExam(db, uid, { name: 'B' })).id;
  });

  it('splits content into chunks on paragraph boundaries and reports the count', async () => {
    const big = Array.from({ length: 30 }, (_, i) => `단락 ${i} ` + '내용'.repeat(60)).join('\n\n');
    const { material, chunks } = await addMaterial(db, uid, examA, '긴 자료', big);
    expect(chunks).toBeGreaterThan(1);
    expect(material.examId).toBe(examA);
    expect((await listMaterials(db, uid, examA)).map((m) => m.title)).toEqual(['긴 자료']);
  });

  it('chunkText keeps chunks near 800 chars and hard-splits oversize paragraphs', async () => {
    const chunks = chunkText('가'.repeat(2000));
    expect(chunks.length).toBe(3);
    expect(chunks.every((c) => Array.from(c).length <= 800)).toBe(true);
    const packed = chunkText(Array.from({ length: 10 }, () => '나'.repeat(300)).join('\n\n'));
    expect(packed.every((c) => Array.from(c).length <= 800)).toBe(true);
    expect(packed.length).toBeLessThan(10);
  });

  it('finds a Korean substring inside a paragraph (trigram FTS)', async () => {
    await addMaterial(db, uid, examA, '정규화 자료', KOREAN_DOC);
    const hits = await searchMaterials(db, uid, examA, '정규화');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].title).toBe('정규화 자료');
    expect(hits[0].snippet).toContain('정규화');
    expect(hits[0].snippet.length).toBeLessThanOrEqual(200);
  });

  it('finds 2-character queries via LIKE fallback', async () => {
    await addMaterial(db, uid, examA, '자료', KOREAN_DOC);
    expect((await searchMaterials(db, uid, examA, 'SQL')).length).toBeGreaterThan(0);
    expect((await searchMaterials(db, uid, examA, '정규')).length).toBeGreaterThan(0);
    expect((await searchMaterials(db, uid, examA, '없는단어입니다')).length).toBe(0);
  });

  it('does not return materials from another exam', async () => {
    await addMaterial(db, uid, examB, 'B 자료', KOREAN_DOC);
    expect(await searchMaterials(db, uid, examA, '정규화')).toEqual([]);
    expect((await searchMaterials(db, uid, examB, '정규화')).length).toBeGreaterThan(0);
  });

  it('handles quotes and special characters in queries safely', async () => {
    await addMaterial(db, uid, examA, '자료', 'He said "hello" to 100% of users_x.');
    await expect(searchMaterials(db, uid, examA, 'said "hello"')).resolves.not.toThrow();
    await expect(searchMaterials(db, uid, examA, '100%')).resolves.not.toThrow();
    expect(await searchMaterials(db, uid, examA, '   ')).toEqual([]);
  });

  it('throws for an unknown exam', async () => {
    await expect(addMaterial(db, uid, 777, 't', 'c')).rejects.toThrow('exam not found: 777');
  });
});
