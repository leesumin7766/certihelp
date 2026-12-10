import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createExam, saveQuestions, startAttempt, recordAnswer, getWrongAnswers, type Db } from '../src/index';

const mc = (n: number) => ({ subject: 'A', type: 'multiple_choice', question: `문제 ${n}`, choices: ['a', 'b'], answer: 0 });

describe('TC-CORE-09 wrong answers', () => {
  let db: Db;
  let examId: number;
  let ids: number[];
  beforeEach(async () => {
    db = await createTestDb();
    examId = (await createExam(db, { name: '시험' })).id;
    ids = (await saveQuestions(db, examId, [mc(1), mc(2), mc(3)], 'mcp')).saved.map((q) => q.id);
  });

  it('includes only questions whose most recent answer is wrong', async () => {
    const att = await startAttempt(db, examId, 'practice', ids);
    await recordAnswer(db, att.id, ids[0], 1); // wrong
    await recordAnswer(db, att.id, ids[1], 0); // right
    const wrong = await getWrongAnswers(db, examId);
    expect(wrong.map((w) => w.question.id)).toEqual([ids[0]]);
    expect(wrong[0].lastSelected).toBe(1);
    expect(typeof wrong[0].answeredAt).toBe('string');
  });

  it('a wrong answer disappears after answering correctly later (same attempt)', async () => {
    const att = await startAttempt(db, examId, 'practice', ids);
    await recordAnswer(db, att.id, ids[0], 1);
    expect(await getWrongAnswers(db, examId)).toHaveLength(1);
    await recordAnswer(db, att.id, ids[0], 0);
    expect(await getWrongAnswers(db, examId)).toHaveLength(0);
  });

  it('a wrong answer disappears after answering correctly in a later attempt', async () => {
    const a1 = await startAttempt(db, examId, 'mock', ids);
    await recordAnswer(db, a1.id, ids[2], 1);
    expect((await getWrongAnswers(db, examId)).map((w) => w.question.id)).toEqual([ids[2]]);

    const a2 = await startAttempt(db, examId, 'practice', [ids[2]]);
    await recordAnswer(db, a2.id, ids[2], 0);
    expect(await getWrongAnswers(db, examId)).toEqual([]);
  });

  it('a question answered wrong later is included even if earlier answer was right', async () => {
    const a1 = await startAttempt(db, examId, 'practice', [ids[0]]);
    await recordAnswer(db, a1.id, ids[0], 0);
    const a2 = await startAttempt(db, examId, 'practice', [ids[0]]);
    await recordAnswer(db, a2.id, ids[0], null);
    expect((await getWrongAnswers(db, examId)).map((w) => w.question.id)).toEqual([ids[0]]);
  });
});
