import { describe, it, expect } from 'vitest';
import { goalTarget, judgeAttempt, percentOf, studyProgress, type SubjectResult } from '../src/index';

const sub = (subject: string, correct: number, total: number): SubjectResult => ({
  subject,
  correct,
  total,
  score: percentOf(correct, total),
});

const CERT = { average: 60, perSubjectMin: 40 };
const PLAIN = { average: 60, perSubjectMin: null };

describe('judgeAttempt (합격 판정)', () => {
  it('certification rule: average of subject scores passes when every subject reaches 40', () => {
    const r = judgeAttempt([sub('A', 5, 5), sub('B', 3, 5), sub('C', 4, 5)], CERT);
    expect(r).toEqual({ passed: true, average: 80, failedSubjects: [] });
  });

  it('a subject below 40 fails even when the average is 60 or more (과락), and that subject is listed', () => {
    // Average 70 clears 60, but 데이터베이스 구축 at 30 is below 40.
    const r = judgeAttempt([sub('소프트웨어 설계', 9, 10), sub('데이터베이스 구축', 3, 10), sub('운영체제', 9, 10)], CERT);
    expect(r.average).toBe(70);
    expect(r.passed).toBe(false);
    expect(r.failedSubjects).toEqual(['데이터베이스 구축']);
  });

  it('a subject at exactly 40 is not 과락; 39 is', () => {
    expect(judgeAttempt([sub('A', 4, 10), sub('B', 10, 10)], CERT).failedSubjects).toEqual([]);
    expect(judgeAttempt([sub('A', 3, 10), sub('B', 10, 10)], CERT).failedSubjects).toEqual(['A']);
  });

  it('the average is the mean of subject scores, so it can fail even without 과락', () => {
    const r = judgeAttempt([sub('A', 5, 10), sub('B', 6, 10), sub('C', 7, 10)], CERT);
    expect(r.average).toBe(60); // 50 + 60 + 70 over 3
    expect(r.passed).toBe(true);
    const low = judgeAttempt([sub('A', 4, 10), sub('B', 5, 10), sub('C', 6, 10)], CERT);
    expect(low).toEqual({ passed: false, average: 50, failedSubjects: [] });
  });

  it('plain rule (unlinked study space): the overall percentage decides and no subject can fail', () => {
    const results = [sub('A', 0, 2), sub('B', 2, 2), sub('C', 2, 2), sub('D', 2, 2), sub('E', 2, 2)];
    // Overall 8/10 = 80%, and subject A is at 0, but the plain rule ignores subjects.
    expect(judgeAttempt(results, PLAIN)).toEqual({ passed: true, average: 80, failedSubjects: [] });
    expect(judgeAttempt([sub('A', 3, 5), sub('B', 3, 5)], { average: 60, perSubjectMin: null }).passed).toBe(true);
    expect(judgeAttempt([sub('A', 2, 5), sub('B', 3, 5)], { average: 60, perSubjectMin: null }).passed).toBe(false);
  });

  it('a subject with no questions in the attempt is ignored: it neither lowers the average nor fails', () => {
    const r = judgeAttempt([sub('A', 10, 10), sub('B', 10, 10), sub('C', 0, 0)], CERT);
    expect(r).toEqual({ passed: true, average: 100, failedSubjects: [] });
  });

  it('rounding: subject scores round to whole points before the average', () => {
    expect(percentOf(1, 3)).toBe(33);
    expect(percentOf(2, 3)).toBe(67);
    expect(percentOf(0, 0)).toBe(0);
    // Subject scores are rounded first (33, 67), so the average is 50; the overall percentage is 3/6 = 50 as well.
    expect(judgeAttempt([sub('A', 1, 3), sub('B', 2, 3)], CERT).average).toBe(50);
    // Averages round half up: (60 + 61) / 2 = 60.5 → 61 is reported, which passes a 60 rule.
    expect(judgeAttempt([sub('A', 6, 10), sub('B', 61, 100)], CERT).average).toBe(61);
    expect(judgeAttempt([sub('A', 59, 100), sub('B', 60, 100)], CERT).average).toBe(60);
  });

  it('an empty attempt scores 0 and fails a rule above 0', () => {
    expect(judgeAttempt([], CERT)).toEqual({ passed: false, average: 0, failedSubjects: [] });
  });
});

describe('study progress (진행률)', () => {
  it('goalTarget is 3× the certification question count, 100 when unknown', () => {
    expect(goalTarget(100)).toBe(300);
    expect(goalTarget(null)).toBe(100);
    expect(goalTarget(undefined)).toBe(100);
    expect(goalTarget(0)).toBe(100);
  });

  it('10 answered questions against a 300 target is 3%, not 100%', () => {
    const p = studyProgress(10, 10, 300);
    expect(p).toMatchObject({ answered: 10, bankSize: 10, target: 300, denominator: 300, bankShort: true });
    expect(p.ratio).toBeCloseTo(10 / 300);
  });

  it('the bank larger than the target sets the denominator, and bankShort is false', () => {
    const p = studyProgress(150, 400, 300);
    expect(p).toMatchObject({ denominator: 400, bankShort: false });
    expect(p.ratio).toBeCloseTo(150 / 400);
  });

  it('with no questions the ratio is 0 and the bank is short', () => {
    expect(studyProgress(0, 0, 100)).toMatchObject({ ratio: 0, bankShort: true, denominator: 100 });
  });
});
