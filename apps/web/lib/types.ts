/** Shapes shared by the API routes and the client components. Never contain answers in mock mode. */

export type Mode = 'practice' | 'mock';
export type Selected = number | string | null;

export interface PublicQuestion {
  id: number;
  /** 'shared': from the certification's question bank (reportable); 'personal': the study space's own question. */
  source: 'personal' | 'shared';
  subject: string;
  type: 'multiple_choice' | 'short_answer';
  question: string;
  choices: string[];
  difficulty: 'easy' | 'medium' | 'hard';
}

export interface StartAttemptResult {
  attemptId: number;
  mode: Mode;
  startedAt: string;
  exam: { name: string; timeLimitMin: number };
  questions: PublicQuestion[];
}

/** Practice mode only: returned after each answer. */
export interface AnswerResult {
  isCorrect: boolean;
  answer: number | string;
  explanation: string;
}

/** One answer already recorded on an unfinished attempt (returned by GET /api/attempts/[id]). */
export interface RecordedAnswer {
  questionId: number;
  selected: Selected;
  /** Practice only: answered questions are revealed, so the verdict and explanation come along. */
  isCorrect?: boolean;
  answer?: number | string;
  explanation?: string;
}

/** Same shape as the start response, plus what was already answered. */
export interface AttemptDetailResult extends StartAttemptResult {
  answers: RecordedAnswer[];
}

/** Summary of an unfinished attempt, shown as the resume / restart choice on the solve page. */
export interface ResumeInfo {
  attemptId: number;
  startedAt: string;
  answered: number;
  total: number;
}
