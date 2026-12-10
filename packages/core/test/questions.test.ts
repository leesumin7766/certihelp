import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createExam, saveQuestions, listQuestions, getQuestion, countBySubject, type Db } from '../src/index';

const good = (subject = 'A과목', over: Record<string, unknown> = {}) => ({
  subject,
  type: 'multiple_choice',
  question: `${subject} 문제`,
  choices: ['a', 'b', 'c'],
  answer: 1,
  ...over,
});

describe('questions repo', () => {
  let db: Db;
  let examId: number;
  beforeEach(async () => {
    db = await createTestDb();
    examId = (await createExam(db, { name: '시험' })).id;
  });

  it('TC-CORE-05 saves only valid items and reports index and reason for rejected ones', async () => {
    const { saved, rejected } = await saveQuestions(
      db,
      examId,
      [good('A과목'), good('A과목', { answer: 9 }), { subject: 'B과목', type: 'short_answer', question: '무엇?', answer: '답' }, 42],
      'mcp',
    );
    expect(saved).toHaveLength(2);
    expect(saved.every((q) => q.createdBy === 'mcp' && q.examId === examId)).toBe(true);
    expect(rejected.map((r) => r.index)).toEqual([1, 3]);
    expect(rejected[0].error).toContain('answer: 정답 번호(9)가 보기 범위(0-2)를 벗어났습니다');
    expect(rejected[1].error.length).toBeGreaterThan(0);
    expect(await listQuestions(db, examId)).toHaveLength(2);
    expect(await getQuestion(db, saved[0].id)).toEqual(saved[0]);
  });

  it('TC-CORE-05 saves the source_ref alias and accepts a numeric string answer', async () => {
    const { saved } = await saveQuestions(db, examId, [good('A', { source_ref: '자료 p.1', answer: '2' })], 'api');
    expect(saved[0].sourceRef).toBe('자료 p.1');
    expect(saved[0].answer).toBe(2);
  });

  it('throws when the exam does not exist', async () => {
    await expect(saveQuestions(db, 999, [good()], 'mcp')).rejects.toThrow('exam not found: 999');
  });

  it('filters by subject, limits, and counts by subject', async () => {
    await saveQuestions(db, examId, [good('A'), good('A'), good('B'), good('C')], 'import');
    expect(await listQuestions(db, examId, { subject: 'A' })).toHaveLength(2);
    expect(await listQuestions(db, examId, { limit: 1 })).toHaveLength(1);
    expect(await listQuestions(db, examId, { random: true })).toHaveLength(4);
    expect(await countBySubject(db, examId)).toEqual([
      { subject: 'A', count: 2 },
      { subject: 'B', count: 1 },
      { subject: 'C', count: 1 },
    ]);
  });

  it('getQuestion returns null for an unknown id', async () => {
    expect(await getQuestion(db, 12345)).toBeNull();
  });
});
