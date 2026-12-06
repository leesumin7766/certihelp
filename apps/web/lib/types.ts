/** Shapes shared by the API routes and the client components. Never contain answers in mock mode. */

export type Mode = 'practice' | 'mock';
export type Selected = number | string | null;

export interface PublicQuestion {
  id: number;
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
