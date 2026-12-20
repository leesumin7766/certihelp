/**
 * Pass judgement (합격 판정). Pure functions, no database access.
 *
 * Two rules exist:
 * - Certification rule (Q-Net 기사 style): the average of the subject scores must reach `average`, and no subject may
 *   score below `perSubjectMin` (과락). The average is the mean of the subject scores, not of all questions.
 * - Plain rule (study spaces not linked to a certification): the overall percentage must reach `average`.
 *   `perSubjectMin` is null, so no subject can fail by 과락.
 */

/** Pass rule as the judgement reads it. perSubjectMin null: no 과락 rule, only the overall score counts. */
export interface JudgeRule {
  average: number;
  perSubjectMin: number | null;
}

/** One subject of an attempt. `score` is 0..100, rounded; see percentOf. */
export interface SubjectResult {
  subject: string;
  correct: number;
  total: number;
  score: number;
}

export interface Judgement {
  passed: boolean;
  /** Mean of the subject scores under the certification rule; overall percentage under the plain rule. */
  average: number;
  /** Subjects below perSubjectMin, in attempt order. Always empty under the plain rule. */
  failedSubjects: string[];
}

/** 0..100 rounded. No questions counts as 0 (the same rule finishAttempt has always used for the overall score). */
export function percentOf(correct: number, total: number): number {
  return total === 0 ? 0 : Math.round((100 * correct) / total);
}

/**
 * Judges an attempt. Subjects with no questions in the attempt are ignored (they neither count toward the average nor
 * can fail). Averages use the rounded subject scores, so the average shown is exactly what the user can add up.
 */
export function judgeAttempt(subjectResults: SubjectResult[], rule: JudgeRule): Judgement {
  const subjects = subjectResults.filter((s) => s.total > 0);
  const failedSubjects =
    rule.perSubjectMin === null ? [] : subjects.filter((s) => s.score < rule.perSubjectMin!).map((s) => s.subject);

  let average: number;
  if (rule.perSubjectMin === null) {
    const correct = subjects.reduce((sum, s) => sum + s.correct, 0);
    const total = subjects.reduce((sum, s) => sum + s.total, 0);
    average = percentOf(correct, total);
  } else {
    average =
      subjects.length === 0 ? 0 : Math.round(subjects.reduce((sum, s) => sum + s.score, 0) / subjects.length);
  }

  return { passed: average >= rule.average && failedSubjects.length === 0, average, failedSubjects };
}
