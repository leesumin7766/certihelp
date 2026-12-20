import type { Judgement, JudgeRule } from '@certihelp/core';

export type VerdictTone = 'pass' | 'fail' | 'fail-subject';

export interface Verdict {
  label: string;
  tone: VerdictTone;
}

/**
 * The badge text for a judgement. "불합격 (과락)" only when the average would have passed and a subject fell below the
 * 과락 line; any other failure is plain "불합격".
 */
export function verdictOf(judgement: Pick<Judgement, 'passed' | 'average' | 'failedSubjects'>, rule: JudgeRule): Verdict {
  if (judgement.passed) return { label: '합격', tone: 'pass' };
  if (judgement.failedSubjects.length > 0 && judgement.average >= rule.average) {
    return { label: '불합격 (과락)', tone: 'fail-subject' };
  }
  return { label: '불합격', tone: 'fail' };
}

/** Short form for cards and headers: "합격 평균 60점·과목 40점" or "합격 60점". */
export function ruleShort(rule: JudgeRule): string {
  return rule.perSubjectMin === null ? `합격 ${rule.average}점` : `합격 평균 ${rule.average}점·과목 ${rule.perSubjectMin}점`;
}

/** "합격 기준: 과목 평균 60점 이상, 과목당 40점 이상" or "합격 기준: 60점 이상". */
export function ruleText(rule: JudgeRule): string {
  return rule.perSubjectMin === null
    ? `합격 기준: ${rule.average}점 이상`
    : `합격 기준: 과목 평균 ${rule.average}점 이상, 과목당 ${rule.perSubjectMin}점 이상`;
}

/**
 * One sentence on why the attempt failed. Null when it passed. A 과락 failure names the subjects; a low average names
 * the average. Both can apply at once, so both sentences can appear.
 */
export function failureReasons(judgement: Pick<Judgement, 'passed' | 'average' | 'failedSubjects'>, rule: JudgeRule): string[] {
  if (judgement.passed) return [];
  const reasons: string[] = [];
  if (judgement.average < rule.average) {
    reasons.push(
      rule.perSubjectMin === null
        ? `점수 ${judgement.average}점으로 합격 기준 ${rule.average}점에 못 미칩니다.`
        : `과목 평균 ${judgement.average}점으로 합격 기준 ${rule.average}점에 못 미칩니다.`,
    );
  }
  if (judgement.failedSubjects.length > 0 && rule.perSubjectMin !== null) {
    const lead = judgement.average >= rule.average ? `평균 ${judgement.average}점이지만 ` : '';
    reasons.push(`${lead}${judgement.failedSubjects.join(', ')} 과목이 ${rule.perSubjectMin}점 미만입니다.`);
  }
  return reasons;
}
