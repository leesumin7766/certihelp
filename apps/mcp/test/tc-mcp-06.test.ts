import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createExam,
  getSubjectStats,
  getWrongAnswers,
  recordAnswer,
  saveQuestions,
  startAttempt,
  type Db,
} from '@certihelp/core';
import { connectInMemory, payload, type Harness } from './helpers';

let uid = '';

describe('TC-MCP-06 get_stats and get_wrong_answers match core data', () => {
  let h: Harness;
  let db: Db;
  let examId: number;
  let ids: number[];

  beforeEach(async () => {
    h = await connectInMemory();
    db = h.db;
    uid = h.userId;
    examId = (await createExam(db, uid, { name: '시험' })).id;
    const mc = (subject: string, answer: number, n: number) => ({
      subject,
      type: 'multiple_choice',
      question: `${subject} 문항 ${n}`,
      choices: ['가', '나', '다'],
      answer,
      explanation: `해설 ${n}`,
    });
    // A: q0 (ans 0), q1 (ans 0), q2 (ans 0) ; B: q3 (ans 1)
    ids = (await saveQuestions(
      db,
      uid,
      examId,
      [mc('A', 0, 0), mc('A', 0, 1), mc('A', 0, 2), mc('B', 1, 3)],
      'mcp',
    )).saved.map((q) => q.id);

    // attempt 1: A q0 correct, A q1 wrong, B q3 correct
    const a1 = await startAttempt(db, uid, examId, 'practice', ids);
    await recordAnswer(db, uid, a1.id, ids[0], 0);
    await recordAnswer(db, uid, a1.id, ids[1], 2); // wrong, last selected 2
    await recordAnswer(db, uid, a1.id, ids[3], 1);
    // attempt 2: q1 corrected to correct (so it must drop out of wrong answers)
    const a2 = await startAttempt(db, uid, examId, 'practice', [ids[1]]);
    await recordAnswer(db, uid, a2.id, ids[1], 0);
  });

  afterEach(async () => {
    await h.close();
  });

  it('get_stats matches getSubjectStats from core', async () => {
    const body = payload(await h.client.callTool({ name: 'get_stats', arguments: { exam_id: examId } }));
    const core = await getSubjectStats(db, uid, examId);
    expect(body.subjects).toEqual(
      core.map((s) => ({
        subject: s.subject,
        question_count: s.questionCount,
        answered_count: s.answeredCount,
        correct_rate: s.correctRate,
      })),
    );
    expect(body.total_questions).toBe(4);
    const a = body.subjects.find((s: { subject: string }) => s.subject === 'A');
    expect(a.question_count).toBe(3);
    expect(a.answered_count).toBe(2);
    expect(a.correct_rate).toBeCloseTo(2 / 3);
  });

  it("get_wrong_answers returns no wrong answers when every question's latest answer is correct", async () => {
    // q1 was wrong in attempt 1 but correct later, so it must not appear.
    const core = await getWrongAnswers(db, uid, examId);
    const body = payload(await h.client.callTool({ name: 'get_wrong_answers', arguments: { exam_id: examId } }));
    expect(body.count).toBe(core.length);
    expect(core.length).toBe(0);
    expect(body.wrong_answers).toEqual([]);
    expect(body.message).toBeTruthy();
  });

  it('get_wrong_answers returns question text, choices, answer, last selection and explanation', async () => {
    // a fresh wrong answer on q2 (latest answer is wrong)
    const a3 = await startAttempt(db, uid, examId, 'practice', [ids[2]]);
    await recordAnswer(db, uid, a3.id, ids[2], 2);

    const core = await getWrongAnswers(db, uid, examId);
    expect(core).toHaveLength(1);

    const body = payload(await h.client.callTool({ name: 'get_wrong_answers', arguments: { exam_id: examId } }));
    expect(body.count).toBe(1);
    const item = body.wrong_answers[0];
    const c = core[0];
    expect(item.question_id).toBe(c.question.id);
    expect(item.subject).toBe('A');
    expect(item.question).toBe(c.question.question);
    expect(item.choices).toEqual(['가', '나', '다']);
    expect(item.answer).toBe(0);
    expect(item.answer_text).toBe('가');
    expect(item.last_selected).toBe(2);
    expect(item.last_selected_text).toBe('다');
    expect(item.explanation).toBe(c.question.explanation);
  });
});
