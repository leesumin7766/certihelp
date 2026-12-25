import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  countBySubject,
  createExam,
  effectivePassRule,
  getAttempt,
  getAttemptResult,
  getAttemptResults,
  getQuestion,
  getQuestionRow,
  getWrongAnswers,
  finishAttempt,
  listGoals,
  loadMockInputs,
  planMock,
  buildMockPlan,
  passRulesByExam,
  questionCountsByExam,
  recordAnswer,
  saveQuestions,
  startAttempt,
  subjectResultsOf,
  type Db,
} from '../src/index';
import { getQuestionRows, getVisibleQuestions } from '../src/repo/questions';

const mc = (subject: string, tag: string, answer = 0) => ({
  subject,
  type: 'multiple_choice',
  question: `${subject}-${tag}`,
  choices: ['a', 'b', 'c', 'd'],
  answer,
});

/**
 * Two users, each with study spaces; one space is linked to a certification (the shared bank applies), one has a
 * certification pass rule, and there are published and draft shared questions plus attempts with answers.
 */
describe('batched reads return what the per-item reads return', () => {
  let db: Db;
  let owner: string;
  let other: string;
  let linked: number;
  let plain: number;
  let foreign: number;
  let ownerQuestionIds: number[];

  beforeEach(async () => {
    db = await createTestDb();
    owner = await createTestUser(db, 'owner@batch.dev');
    other = await createTestUser(db, 'other@batch.dev');
    const certId = (
      await db.execute("SELECT id FROM certifications WHERE slug = 'info-processing-engineer'")
    ).rows[0].id as number;

    linked = (await createExam(db, owner, { name: '연결된 공간', subjects: ['데이터베이스', '운영체제'] })).id;
    plain = (await createExam(db, owner, { name: '일반 공간' })).id;
    foreign = (await createExam(db, other, { name: '타인 공간' })).id;
    await db.execute({ sql: 'UPDATE exams SET cert_id = ? WHERE id IN (?, ?)', args: [certId, linked, foreign] });

    ownerQuestionIds = (
      await saveQuestions(db, owner, linked, [mc('데이터베이스', 'a', 1), mc('데이터베이스', 'b', 2), mc('운영체제', 'c', 3)], 'mcp')
    ).saved.map((q) => q.id);
    const plainIds = (await saveQuestions(db, owner, plain, [mc('네트워크', 'p', 0)], 'mcp')).saved.map((q) => q.id);
    await saveQuestions(db, other, foreign, [mc('데이터베이스', 'x', 0)], 'mcp');

    // Shared questions of the certification: one published, one draft. Only the published one is available.
    const now = new Date().toISOString();
    for (const [tag, status] of [
      ['pub', 'published'],
      ['draft', 'draft'],
    ] as const) {
      await db.execute({
        sql: `INSERT INTO questions (exam_id, subject, type, question, choices, answer, explanation, difficulty, source_ref, created_by, created_at, cert_id, scope, status)
              VALUES (NULL, '운영체제', 'multiple_choice', ?, '["a","b"]', '0', '', 'medium', NULL, 'import', ?, ?, 'shared', ?)`,
        args: [`shared-${tag}`, now, certId, status],
      });
    }
    // Attempts in the linked space (the first answers the shared question too) and in the plain space.
    const sharedPublished = (
      await db.execute("SELECT id FROM questions WHERE scope = 'shared' AND status = 'published' LIMIT 1")
    ).rows[0].id as number;
    const att1 = await startAttempt(db, owner, linked, 'practice', [...ownerQuestionIds, sharedPublished]);
    await recordAnswer(db, owner, att1.id, ownerQuestionIds[0], 1);
    await recordAnswer(db, owner, att1.id, ownerQuestionIds[1], 0);
    await recordAnswer(db, owner, att1.id, ownerQuestionIds[2], 3);
    await recordAnswer(db, owner, att1.id, sharedPublished, 0);
    await finishAttempt(db, owner, att1.id);
    const att2 = await startAttempt(db, owner, linked, 'mock', ownerQuestionIds);
    await recordAnswer(db, owner, att2.id, ownerQuestionIds[0], 0);
    await finishAttempt(db, owner, att2.id);
    const att3 = await startAttempt(db, owner, plain, 'practice', plainIds);
    await recordAnswer(db, owner, att3.id, plainIds[0], 0);
    await finishAttempt(db, owner, att3.id);
  });

  it('questionCountsByExam matches the sum of countBySubject for every space of the user', async () => {
    const counts = await questionCountsByExam(db, owner);
    for (const examId of [linked, plain]) {
      const perSubject = await countBySubject(db, owner, examId);
      expect(counts.get(examId)).toBe(perSubject.reduce((sum, r) => sum + r.count, 0));
    }
    // The linked space sees its 3 personal questions and the 1 published shared question, never the draft.
    expect(counts.get(linked)).toBe(4);
    // Another user's space is not part of this user's map.
    expect(counts.has(foreign)).toBe(false);
  });

  it('passRulesByExam matches effectivePassRule for every space of the user', async () => {
    await db.execute({
      sql: `UPDATE certifications SET pass_rule = ? WHERE slug = 'info-processing-engineer'`,
      args: [JSON.stringify({ average: 60, perSubjectMin: 40 })],
    });
    const rules = await passRulesByExam(db, owner);
    for (const examId of [linked, plain]) {
      expect(rules.get(examId)).toEqual(await effectivePassRule(db, examId));
    }
    expect(rules.get(linked)!.source).toBe('certification');
    expect(rules.get(plain)!.source).toBe('exam');
  });

  it('getAttemptResults matches getAttemptResult and the subject results of each attempt', async () => {
    const ids = (await db.execute({ sql: 'SELECT id FROM attempts ORDER BY id', args: [] })).rows.map((r) => Number(r.id));
    const batch = await getAttemptResults(db, owner, ids);
    expect(batch.size).toBe(ids.length);
    for (const id of ids) {
      const single = (await getAttemptResult(db, owner, id))!;
      expect(batch.get(id)).toEqual(single);
      // Same per-subject numbers as the stand-alone subject query (order aside).
      const expected = (await subjectResultsOf(db, id)).map((s) => `${s.subject}:${s.correct}/${s.total}`).sort();
      const actual = batch.get(id)!.subjects.map((s) => `${s.subject}:${s.correct}/${s.total}`).sort();
      expect(actual).toEqual(expected);
    }
  });

  it('getAttemptResults leaves out attempts of another user and unknown ids', async () => {
    const otherExam = (await db.execute({ sql: 'SELECT id FROM exams WHERE user_id = ?', args: [other] })).rows[0].id as number;
    const otherQuestion = (await db.execute({ sql: 'SELECT id FROM questions WHERE exam_id = ?', args: [otherExam] })).rows[0].id as number;
    const foreignAttempt = await startAttempt(db, other, otherExam, 'practice', [otherQuestion]);
    const map = await getAttemptResults(db, owner, [foreignAttempt.id, 99999]);
    expect(map.size).toBe(0);
    expect(await getAttemptResult(db, owner, foreignAttempt.id)).toBeNull();
    expect(await getAttemptResults(db, owner, [])).toEqual(new Map());
  });

  it('getAttempt answers carry the same question rows as getQuestionRow', async () => {
    const attemptId = (await db.execute({ sql: 'SELECT id FROM attempts WHERE exam_id = ? ORDER BY id LIMIT 1', args: [linked] })).rows[0].id as number;
    const full = (await getAttempt(db, owner, attemptId))!;
    expect(full.answers.length).toBeGreaterThan(0);
    for (const a of full.answers) {
      expect(a.question).toEqual(await getQuestionRow(db, a.questionId));
    }
  });

  it('getWrongAnswers carries the same question as getQuestion for every row', async () => {
    const wrong = await getWrongAnswers(db, owner, linked);
    expect(wrong.length).toBeGreaterThan(0);
    for (const w of wrong) {
      expect(w.question).toEqual(await getQuestion(db, owner, w.question.id));
    }
  });

  it('getVisibleQuestions and getQuestionRows agree with the single-row readers', async () => {
    const ids = (await db.execute("SELECT id FROM questions")).rows.map((r) => Number(r.id));
    const visible = await getVisibleQuestions(db, owner, ids);
    const rows = await getQuestionRows(db, ids);
    for (const id of ids) {
      expect(rows.get(id)).toEqual(await getQuestionRow(db, id));
      const single = await getQuestion(db, owner, id);
      if (single) expect(visible.get(id)).toEqual(single);
      else expect(visible.has(id)).toBe(false);
    }
    // The other user's personal question is not visible to the owner.
    const foreignQuestion = (await db.execute({ sql: 'SELECT id FROM questions WHERE exam_id = ?', args: [foreign] })).rows[0].id as number;
    expect(visible.has(foreignQuestion)).toBe(false);
  });

  it('planMock over loaded inputs gives the same structure as buildMockPlan for every mock kind', async () => {
    const inputs = await loadMockInputs(db, owner, linked);
    for (const kind of ['full', 'quick'] as const) {
      const shared = planMock(inputs, kind);
      const single = await buildMockPlan(db, owner, linked, kind);
      expect(shared.kind).toBe(single.kind);
      expect(shared.linked).toBe(single.linked);
      expect(shared.perSubject).toEqual(single.perSubject);
      expect(shared.timeLimitMin).toBe(single.timeLimitMin);
      expect(shared.questionIds.length).toBe(single.questionIds.length);
    }
  });

  it('listGoals returns the same list when nothing waits for an official round', async () => {
    const certId = (
      await db.execute("SELECT id FROM certifications WHERE slug = 'info-processing-engineer'")
    ).rows[0].id as number;
    expect(certId).toBeGreaterThan(0);
    const { createGoal } = await import('../src/index');
    await createGoal(db, owner, { certSlug: 'info-processing-engineer', targetDate: '2027-06-30' }, '2026-12-24');
    const first = await listGoals(db, owner, '2026-12-24');
    const second = await listGoals(db, owner, '2026-12-24');
    expect(second).toEqual(first);
    expect(first).toHaveLength(1);
  });
});
