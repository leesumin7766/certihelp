import { describe, it, expect, beforeEach } from 'vitest';
import { openDb, createExam, addMaterial, searchMaterials, listMaterials, type Db } from '../src/index';
import { chunkText } from '../src/repo/materials';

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
  beforeEach(() => {
    db = openDb(':memory:');
    examA = createExam(db, { name: 'A' }).id;
    examB = createExam(db, { name: 'B' }).id;
  });

  it('splits content into chunks on paragraph boundaries and reports the count', () => {
    const big = Array.from({ length: 30 }, (_, i) => `단락 ${i} ` + '내용'.repeat(60)).join('\n\n');
    const { material, chunks } = addMaterial(db, examA, '긴 자료', big);
    expect(chunks).toBeGreaterThan(1);
    expect(material.examId).toBe(examA);
    expect(listMaterials(db, examA).map((m) => m.title)).toEqual(['긴 자료']);
  });

  it('chunkText keeps chunks near 800 chars and hard-splits oversize paragraphs', () => {
    const chunks = chunkText('가'.repeat(2000));
    expect(chunks.length).toBe(3);
    expect(chunks.every((c) => Array.from(c).length <= 800)).toBe(true);
    const packed = chunkText(Array.from({ length: 10 }, () => '나'.repeat(300)).join('\n\n'));
    expect(packed.every((c) => Array.from(c).length <= 800)).toBe(true);
    expect(packed.length).toBeLessThan(10);
  });

  it('finds a Korean substring inside a paragraph (trigram FTS)', () => {
    addMaterial(db, examA, '정규화 자료', KOREAN_DOC);
    const hits = searchMaterials(db, examA, '정규화');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].title).toBe('정규화 자료');
    expect(hits[0].snippet).toContain('정규화');
    expect(hits[0].snippet.length).toBeLessThanOrEqual(200);
  });

  it('finds 2-character queries via LIKE fallback', () => {
    addMaterial(db, examA, '자료', KOREAN_DOC);
    expect(searchMaterials(db, examA, 'SQL').length).toBeGreaterThan(0);
    expect(searchMaterials(db, examA, '정규').length).toBeGreaterThan(0);
    expect(searchMaterials(db, examA, '없는단어입니다').length).toBe(0);
  });

  it('does not return materials from another exam', () => {
    addMaterial(db, examB, 'B 자료', KOREAN_DOC);
    expect(searchMaterials(db, examA, '정규화')).toEqual([]);
    expect(searchMaterials(db, examB, '정규화').length).toBeGreaterThan(0);
  });

  it('handles quotes and special characters in queries safely', () => {
    addMaterial(db, examA, '자료', 'He said "hello" to 100% of users_x.');
    expect(() => searchMaterials(db, examA, 'said "hello"')).not.toThrow();
    expect(() => searchMaterials(db, examA, '100%')).not.toThrow();
    expect(searchMaterials(db, examA, '   ')).toEqual([]);
  });

  it('throws for an unknown exam', () => {
    expect(() => addMaterial(db, 777, 't', 'c')).toThrow('exam not found: 777');
  });
});
