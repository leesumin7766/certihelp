import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  addMaterial, createExam, deleteExam, deleteQuestion, deleteSummary, deleteUserData, getExam, getQuestion,
  getSummary, listQuestions, saveQuestions, saveSummary, searchMaterials, startAttempt, recordAnswer, finishAttempt,
  updateExam, updateQuestion, type Db,
} from '../src/index';

const mc = (subject: string, answer: number, question = `${subject}-${answer}`) => ({
  subject, type: 'multiple_choice', question, choices: ['a', 'b', 'c', 'd'], answer, explanation: '해설',
  difficulty: 'medium',
});

/** Row counts of every table that can hold exam data (FTS included), for "zero rows left" checks. */
async function countRows(db: Db, examId: number, userId: string): Promise<Record<string, number>> {
  const q = async (sql: string, args: (number | string)[] = []) =>
    Number((await db.execute({ sql, args })).rows[0]!.n);
  const attemptIds = 'SELECT id FROM attempts WHERE exam_id = ?';
  return {
    exams: await q('SELECT COUNT(*) AS n FROM exams WHERE id = ?', [examId]),
    materials: await q('SELECT COUNT(*) AS n FROM materials WHERE exam_id = ?', [examId]),
    material_chunks: await q('SELECT COUNT(*) AS n FROM material_chunks WHERE exam_id = ?', [examId]),
    materials_fts: await q('SELECT COUNT(*) AS n FROM materials_fts WHERE exam_id = ?', [examId]),
    questions: await q('SELECT COUNT(*) AS n FROM questions WHERE exam_id = ?', [examId]),
    attempts: await q('SELECT COUNT(*) AS n FROM attempts WHERE exam_id = ?', [examId]),
    attempt_questions: await q(`SELECT COUNT(*) AS n FROM attempt_questions WHERE attempt_id IN (${attemptIds})`, [examId]),
    attempt_answers: await q(`SELECT COUNT(*) AS n FROM attempt_answers WHERE attempt_id IN (${attemptIds})`, [examId]),
    summaries: await q('SELECT COUNT(*) AS n FROM summaries WHERE exam_id = ?', [examId]),
    user: await q('SELECT COUNT(*) AS n FROM "user" WHERE id = ?', [userId]),
  };
}

describe('content management (owner only)', () => {
  let db: Db;
  let uid = '';
  let other = '';
  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'owner@test.dev');
    other = await createTestUser(db, 'other@test.dev');
  });

  describe('updateExam', () => {
    it('changes only the given fields and keeps the rest', async () => {
      const e = await createExam(db, uid, { name: '정보처리기사', subjects: ['DB'], description: '설명', timeLimitMin: 90, passScore: 60 });
      const u = await updateExam(db, uid, e.id, { name: '정보처리기사 필기', passScore: 70 });
      expect(u).toMatchObject({ id: e.id, name: '정보처리기사 필기', passScore: 70, timeLimitMin: 90, subjects: ['DB'], description: '설명' });
      expect(await getExam(db, uid, e.id)).toEqual(u);
    });

    it('clears the description when an empty string is sent', async () => {
      const e = await createExam(db, uid, { name: '시험', description: '지울 설명' });
      expect((await updateExam(db, uid, e.id, { description: '' }))?.description).toBeNull();
    });

    it('returns null for another user and leaves the exam unchanged', async () => {
      const e = await createExam(db, uid, { name: '내 시험' });
      expect(await updateExam(db, other, e.id, { name: '탈취' })).toBeNull();
      expect((await getExam(db, uid, e.id))?.name).toBe('내 시험');
    });

    it('rejects invalid patches with a Korean-readable message', async () => {
      const e = await createExam(db, uid, { name: '시험' });
      await expect(updateExam(db, uid, e.id, { name: '' })).rejects.toThrow(/name/);
      await expect(updateExam(db, uid, e.id, { passScore: 101 })).rejects.toThrow(/passScore/);
      await expect(updateExam(db, uid, e.id, { timeLimitMin: 0 })).rejects.toThrow();
    });
  });

  describe('deleteExam', () => {
    it('removes every row of the exam (FTS and attempts included) and nothing else', async () => {
      const keep = await createExam(db, uid, { name: '남을 시험' });
      const target = await createExam(db, uid, { name: '지울 시험' });
      await addMaterial(db, uid, target.id, '자료', '정규화는 이상 현상을 줄이기 위해 테이블을 분해하는 과정이다. 3NF는 이행 함수 종속을 제거한다.');
      const [q1, q2] = (await saveQuestions(db, uid, target.id, [mc('A', 0), mc('B', 1)], 'mcp')).saved;
      await saveQuestions(db, uid, keep.id, [mc('C', 2)], 'mcp');
      const attempt = await startAttempt(db, uid, target.id, 'mock', [q1!.id, q2!.id]);
      await recordAnswer(db, uid, attempt.id, q1!.id, 0);
      await finishAttempt(db, uid, attempt.id);
      await saveSummary(db, uid, target.id, { title: '요약', markdown: '# 요약' });
      const before = await countRows(db, target.id, uid);
      expect(before.materials_fts).toBeGreaterThan(0);
      expect(before.attempt_answers).toBe(1);

      expect(await deleteExam(db, uid, target.id)).toBe(true);

      const after = await countRows(db, target.id, uid);
      for (const [table, n] of Object.entries(after)) {
        if (table === 'user') expect(n, table).toBe(1);
        else expect(n, table).toBe(0);
      }
      expect(await getExam(db, uid, keep.id)).not.toBeNull();
      expect(await listQuestions(db, uid, keep.id)).toHaveLength(1);
      expect(await searchMaterials(db, uid, keep.id, '정규화')).toEqual([]);
    });

    it('returns false for another user, and their exam is untouched', async () => {
      const e = await createExam(db, uid, { name: '내 시험' });
      await saveQuestions(db, uid, e.id, [mc('A', 0)], 'mcp');
      expect(await deleteExam(db, other, e.id)).toBe(false);
      expect(await getExam(db, uid, e.id)).not.toBeNull();
      expect(await listQuestions(db, uid, e.id)).toHaveLength(1);
    });
  });

  describe('updateQuestion', () => {
    it('replaces the content with a validated question', async () => {
      const e = await createExam(db, uid, { name: '시험' });
      const [q] = (await saveQuestions(db, uid, e.id, [mc('A', 0)], 'mcp')).saved;
      const u = await updateQuestion(db, uid, q!.id, { ...mc('B', 2, '새 문제'), explanation: '새 해설', difficulty: 'hard' });
      expect(u).toMatchObject({ id: q!.id, subject: 'B', question: '새 문제', answer: 2, explanation: '새 해설', difficulty: 'hard', createdBy: 'mcp' });
      expect(await getQuestion(db, uid, q!.id)).toEqual(u);
    });

    it('rejects an invalid question with the Korean rule message and keeps the old one', async () => {
      const e = await createExam(db, uid, { name: '시험' });
      const [q] = (await saveQuestions(db, uid, e.id, [mc('A', 0)], 'mcp')).saved;
      await expect(updateQuestion(db, uid, q!.id, mc('A', 7))).rejects.toThrow('answer: 정답 번호(7)가 보기 범위(0-3)를 벗어났습니다');
      expect((await getQuestion(db, uid, q!.id))?.answer).toBe(0);
    });

    it('returns null for another user', async () => {
      const e = await createExam(db, uid, { name: '시험' });
      const [q] = (await saveQuestions(db, uid, e.id, [mc('A', 0)], 'mcp')).saved;
      expect(await updateQuestion(db, other, q!.id, mc('X', 1))).toBeNull();
      expect(await getQuestion(db, uid, q!.id)).not.toBeNull();
    });
  });

  describe('deleteQuestion', () => {
    it('removes the question and its answer rows; the attempt keeps its stored score', async () => {
      const e = await createExam(db, uid, { name: '시험' });
      const [q1, q2] = (await saveQuestions(db, uid, e.id, [mc('A', 0), mc('A', 1)], 'mcp')).saved;
      const attempt = await startAttempt(db, uid, e.id, 'mock', [q1!.id, q2!.id]);
      await recordAnswer(db, uid, attempt.id, q1!.id, 0);
      await recordAnswer(db, uid, attempt.id, q2!.id, 0);
      const done = await finishAttempt(db, uid, attempt.id);
      expect(done.total).toBe(2);

      expect(await deleteQuestion(db, uid, q1!.id)).toBe(true);
      expect(await getQuestion(db, uid, q1!.id)).toBeNull();
      const rows = await countRows(db, e.id, uid);
      expect(rows.questions).toBe(1);
      expect(rows.attempt_answers).toBe(1);
      expect(rows.attempt_questions).toBe(1);
      expect(rows.attempts).toBe(1);
      const kept = await db.execute({ sql: 'SELECT score, total FROM attempts WHERE id = ?', args: [attempt.id] });
      expect(Number(kept.rows[0]!.total)).toBe(2);
    });

    it('returns false for another user', async () => {
      const e = await createExam(db, uid, { name: '시험' });
      const [q] = (await saveQuestions(db, uid, e.id, [mc('A', 0)], 'mcp')).saved;
      expect(await deleteQuestion(db, other, q!.id)).toBe(false);
      expect(await getQuestion(db, uid, q!.id)).not.toBeNull();
    });
  });

  describe('deleteSummary', () => {
    it('deletes the owner summary and reports missing or foreign ids as false', async () => {
      const e = await createExam(db, uid, { name: '시험' });
      const s = await saveSummary(db, uid, e.id, { title: '요약', markdown: '# 요약' });
      expect(await deleteSummary(db, other, s.id)).toBe(false);
      expect(await deleteSummary(db, uid, s.id)).toBe(true);
      expect(await getSummary(db, uid, s.id)).toBeNull();
      expect(await deleteSummary(db, uid, s.id)).toBe(false);
    });
  });

  it('deleteUserData still removes everything after the exam functions are in use', async () => {
    const e = await createExam(db, uid, { name: '시험' });
    await saveQuestions(db, uid, e.id, [mc('A', 0)], 'mcp');
    await deleteUserData(db, uid);
    expect((await countRows(db, e.id, uid)).exams).toBe(0);
  });
});
