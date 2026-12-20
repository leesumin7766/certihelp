import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers';
import { createTestUser } from '../src/testing';
import {
  createExam, createGoal, finishAttempt, getAttemptResult, getAttempt, listAttempts, recordAnswer, saveQuestions,
  startAttempt, type Db,
} from '../src/index';

// 정보처리기사 (catalog): 5 subjects, 60 average and 40 per subject.
const SUBJECTS = ['소프트웨어 설계', '소프트웨어 개발', '데이터베이스 구축', '프로그래밍 언어 활용', '정보시스템 구축관리'];
const TODAY = '2026-12-20';

const mc = (subject: string, n: number, answer: number) => ({
  subject, type: 'multiple_choice', question: `${subject} 문제 ${n}`, choices: ['a', 'b', 'c', 'd'], answer,
});

/** Two questions per subject, answer 0 each. */
function tenQuestions() {
  return SUBJECTS.flatMap((s) => [mc(s, 1, 0), mc(s, 2, 0)]);
}

describe('TC-CORE-24 pass judgement with 과락 (attempts)', () => {
  let db: Db;
  let uid: string;

  beforeEach(async () => {
    db = await createTestDb();
    uid = await createTestUser(db, 'pass-owner@test.dev');
  });

  /** Answers every question: correct (answer 0) unless its subject is in `wrongSubjects`, where all are wrong. */
  async function runAttempt(examId: number, wrongSubjects: string[] = []) {
    const qs = await saveQuestions(db, uid, examId, tenQuestions(), 'mcp');
    const attempt = await startAttempt(db, uid, examId, 'mock', qs.saved.map((q) => q.id));
    for (const q of qs.saved) {
      await recordAnswer(db, uid, attempt.id, q.id, wrongSubjects.includes(q.subject) ? 1 : 0);
    }
    await finishAttempt(db, uid, attempt.id);
    return attempt.id;
  }

  it('a 정보처리기사-linked space: average 80 with 데이터베이스 구축 at 0 is 불합격 with that subject listed', async () => {
    const { examId } = await createGoal(db, uid, { certSlug: 'info-processing-engineer', targetDate: '2027-02-01' }, TODAY);
    const attemptId = await runAttempt(examId!, ['데이터베이스 구축']);

    const result = (await getAttemptResult(db, uid, attemptId))!;
    expect(result.rule).toEqual({ average: 60, perSubjectMin: 40, source: 'certification' });
    expect(result.judgement).toEqual({ passed: false, average: 80, failedSubjects: ['데이터베이스 구축'] });
    expect(result.attempt.score).toBe(80);
    const db_ = result.subjects.find((s) => s.subject === '데이터베이스 구축')!;
    expect(db_).toMatchObject({ correct: 0, total: 2, score: 0 });
    expect(result.subjects.map((s) => s.subject)).toEqual(SUBJECTS);

    // Stored at finish time.
    expect(await getAttempt(db, uid, attemptId)).toMatchObject({ passed: false, failedSubjects: ['데이터베이스 구축'] });
    const listed = (await listAttempts(db, uid, examId!))[0];
    expect(listed).toMatchObject({ id: attemptId, passed: false, failedSubjects: ['데이터베이스 구축'] });
  });

  it('a 정보처리기사-linked space with every subject at or above 40 and average 60+ passes', async () => {
    const { examId } = await createGoal(db, uid, { certSlug: 'info-processing-engineer', targetDate: '2027-02-01' }, TODAY);
    const attemptId = await runAttempt(examId!, []);
    const result = (await getAttemptResult(db, uid, attemptId))!;
    expect(result.judgement).toEqual({ passed: true, average: 100, failedSubjects: [] });
  });

  it('an unlinked study space uses the overall score against its pass score (60%: passes)', async () => {
    const exam = await createExam(db, uid, { name: '독립 시험', passScore: 60 });
    const qs = await saveQuestions(db, uid, exam.id, [
      mc('A', 1, 0), mc('A', 2, 0), mc('A', 3, 0), mc('A', 4, 0), mc('A', 5, 0),
    ], 'mcp');
    const attempt = await startAttempt(db, uid, exam.id, 'mock', qs.saved.map((q) => q.id));
    for (const [i, q] of qs.saved.entries()) await recordAnswer(db, uid, attempt.id, q.id, i < 3 ? 0 : 1);
    await finishAttempt(db, uid, attempt.id);

    const result = (await getAttemptResult(db, uid, attempt.id))!;
    expect(result.rule).toEqual({ average: 60, perSubjectMin: null, source: 'exam' });
    expect(result.attempt.score).toBe(60);
    expect(result.judgement).toEqual({ passed: true, average: 60, failedSubjects: [] });
  });

  it('a subject with 0 questions in the attempt does not appear in the subject results', async () => {
    const exam = await createExam(db, uid, { name: '일부 과목', passScore: 60 });
    const all = await saveQuestions(db, uid, exam.id, [mc('A', 1, 0), mc('B', 1, 0)], 'mcp');
    // Attempt only the A question.
    const attempt = await startAttempt(db, uid, exam.id, 'practice', [all.saved[0].id]);
    await recordAnswer(db, uid, attempt.id, all.saved[0].id, 0);
    const result = (await getAttemptResult(db, uid, attempt.id))!;
    expect(result.subjects).toEqual([{ subject: 'A', correct: 1, total: 1, score: 100 }]);
  });

  it('an attempt finished before v10 (NULL stored verdict) is judged on the fly when shown', async () => {
    const { examId } = await createGoal(db, uid, { certSlug: 'info-processing-engineer', targetDate: '2027-02-01' }, TODAY);
    const attemptId = await runAttempt(examId!, ['데이터베이스 구축']);
    await db.execute({ sql: 'UPDATE attempts SET passed = NULL, failed_subjects = NULL WHERE id = ?', args: [attemptId] });

    const result = (await getAttemptResult(db, uid, attemptId))!;
    expect(result.judgement).toEqual({ passed: false, average: 80, failedSubjects: ['데이터베이스 구축'] });
    expect(result.attempt.passed).toBeNull();
  });

  it('an unfinished attempt has no judgement; another user gets null', async () => {
    const exam = await createExam(db, uid, { name: '미완료' });
    const qs = await saveQuestions(db, uid, exam.id, [mc('A', 1, 0)], 'mcp');
    const attempt = await startAttempt(db, uid, exam.id, 'practice', [qs.saved[0].id]);
    const open = (await getAttemptResult(db, uid, attempt.id))!;
    expect(open.judgement).toBeNull();
    const other = await createTestUser(db, 'pass-other@test.dev');
    expect(await getAttemptResult(db, other, attempt.id)).toBeNull();
  });
});
