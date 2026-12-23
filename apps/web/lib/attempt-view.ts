import type { Attempt, AttemptAnswer, Question } from '@certihelp/core';
import type { PublicQuestion, RecordedAnswer, Selected } from './types';

/** Strips answer and explanation: those are only revealed by the answer endpoint (practice) or never (mock). */
export function toPublic(q: Question): PublicQuestion {
  return {
    id: q.id,
    source: q.source,
    subject: q.subject,
    type: q.type,
    question: q.question,
    choices: q.choices,
    difficulty: q.difficulty,
  };
}

/**
 * Recorded answers for a resumed attempt. Practice reveals each answered question (it always did),
 * so it also carries the verdict and explanation. Mock never reveals them before submission.
 */
export function toRecorded(mode: Attempt['mode'], answers: (AttemptAnswer & { question: Question })[]): RecordedAnswer[] {
  return answers.map((a): RecordedAnswer => {
    const base = { questionId: a.questionId, selected: a.selected as Selected };
    if (mode !== 'practice') return base;
    return { ...base, isCorrect: a.isCorrect, answer: a.question.answer, explanation: a.question.explanation };
  });
}

/** A recorded answer counts as "답함" unless it is empty (a cleared short answer is stored as null). */
export function isAnsweredSelection(selected: Selected | undefined): boolean {
  return selected !== null && selected !== undefined;
}
