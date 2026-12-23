/**
 * Study progress (진행률). Pure functions, no database access.
 *
 * Coverage = distinct questions answered at least once ÷ max(question bank size, target). The target is three times the
 * certification's question count (정보처리기사 100 → 300), or 100 when the certification is unknown. The denominator
 * never drops below the target, so a handful of solved questions cannot read as 100%.
 */

export const DEFAULT_GOAL_TARGET = 100;
export const TARGET_MULTIPLIER = 3;

/** The question target for a certification's question count (null or 0 means unknown). */
export function goalTarget(certQuestionCount: number | null | undefined): number {
  return certQuestionCount && certQuestionCount > 0 ? certQuestionCount * TARGET_MULTIPLIER : DEFAULT_GOAL_TARGET;
}

export interface StudyProgress {
  /** Distinct questions answered at least once. */
  answered: number;
  /** Questions in the study space's bank. */
  bankSize: number;
  target: number;
  /** max(bankSize, target): what the ring is a share of. */
  denominator: number;
  /** 0..1 */
  ratio: number;
  /** The bank is smaller than the target: show the "add more questions" hint. */
  bankShort: boolean;
}

export function studyProgress(answered: number, bankSize: number, target: number): StudyProgress {
  const denominator = Math.max(bankSize, target);
  return {
    answered,
    bankSize,
    target,
    denominator,
    ratio: denominator > 0 ? Math.min(1, answered / denominator) : 0,
    bankShort: bankSize < target,
  };
}
