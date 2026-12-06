import { z } from 'zod';

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export const QUESTION_TYPES = ['multiple_choice', 'short_answer'] as const;
export const CREATED_BY = ['mcp', 'api', 'import'] as const;
export const ATTEMPT_MODES = ['practice', 'mock'] as const;

export type Difficulty = (typeof DIFFICULTIES)[number];
export type QuestionType = (typeof QUESTION_TYPES)[number];
export type CreatedBy = (typeof CREATED_BY)[number];
export type AttemptMode = (typeof ATTEMPT_MODES)[number];

/** Formats zod issues as "path: message; ..." (custom messages are self-describing, so no path prefix). */
export function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((i) => (i.path.length && i.code !== 'custom' ? `${i.path.join('.')}: ${i.message}` : i.message))
    .join('; ');
}

// ---- Exam ----

export const ExamInput = z.object({
  name: z.string().trim().min(1, 'name is required').max(100, 'name must be at most 100 characters'),
  description: z.string().trim().optional(),
  subjects: z.array(z.string().trim().min(1, 'subject must not be empty')).default([]),
  timeLimitMin: z.number().int().positive().default(60),
  passScore: z.number().int().min(0).max(100).default(60),
});
/** Input type: optional fields may be omitted (defaults applied by createExam). */
export type ExamInput = z.input<typeof ExamInput>;

// ---- Question ----

const RawQuestion = z.object({
  subject: z.string().trim().min(1, 'subject is required'),
  type: z.enum(QUESTION_TYPES, { error: 'type must be multiple_choice or short_answer' }),
  question: z.string().trim().min(1, 'question must not be empty'),
  choices: z.array(z.string()).optional(),
  answer: z.unknown().refine((v) => v !== undefined, 'answer is required'),
  explanation: z.string().default(''),
  difficulty: z.enum(DIFFICULTIES, { error: 'difficulty must be easy, medium or hard' }).default('medium'),
  sourceRef: z.string().optional(),
  source_ref: z.string().optional(), // alias sent by AI clients
});

export type QuestionInput = {
  subject: string;
  type: QuestionType;
  question: string;
  /** multiple_choice: 2..6 trimmed choices; short_answer: always [] */
  choices: string[];
  /** multiple_choice: 0-based index (integer); short_answer: trimmed non-empty string */
  answer: number | string;
  explanation: string;
  difficulty: Difficulty;
  sourceRef?: string;
};

export const QuestionInput = RawQuestion.superRefine((q, ctx) => {
  if (q.type === 'multiple_choice') {
    if (!q.choices) {
      ctx.addIssue({ code: 'custom', message: 'choices is required for multiple_choice', path: ['choices'] });
      return;
    }
    const n = q.choices.length;
    if (n < 2 || n > 6) {
      ctx.addIssue({ code: 'custom', message: `choices must have 2-6 items (got ${n})`, path: ['choices'] });
      return;
    }
    q.choices.forEach((c, i) => {
      if (c.trim() === '') ctx.addIssue({ code: 'custom', message: `choice ${i} is empty`, path: ['choices', i] });
    });
    let a: unknown = q.answer;
    if (typeof a === 'string' && /^\s*\d+\s*$/.test(a)) a = Number(a);
    if (typeof a !== 'number' || !Number.isInteger(a)) {
      ctx.addIssue({ code: 'custom', message: 'answer must be an integer choice index (0-based) for multiple_choice', path: ['answer'] });
    } else if (a < 0 || a > n - 1) {
      ctx.addIssue({ code: 'custom', message: `answer ${a} is out of range (0-${n - 1})`, path: ['answer'] });
    }
  } else {
    if (typeof q.answer !== 'string' || q.answer.trim() === '') {
      ctx.addIssue({ code: 'custom', message: 'answer must be a non-empty string for short_answer', path: ['answer'] });
    }
  }
}).transform((q): QuestionInput => {
  const isMc = q.type === 'multiple_choice';
  return {
    subject: q.subject,
    type: q.type,
    question: q.question,
    choices: isMc ? (q.choices ?? []).map((c) => c.trim()) : [],
    answer: isMc ? Number(q.answer) : String(q.answer).trim(),
    explanation: q.explanation,
    difficulty: q.difficulty,
    sourceRef: (q.sourceRef ?? q.source_ref)?.trim() || undefined,
  };
});

/** Validates one raw question (any AI client's JSON). Never throws. */
export function validateQuestion(raw: unknown): { ok: true; value: QuestionInput } | { ok: false; error: string } {
  const r = QuestionInput.safeParse(raw);
  if (r.success) return { ok: true, value: r.data };
  return { ok: false, error: formatIssues(r.error) };
}

// ---- Summary ----

export const SummaryInput = z.object({
  title: z.string().trim().min(1, 'title is required').max(200, 'title must be at most 200 characters'),
  markdown: z.string().trim().min(1, 'markdown is required'),
});
export type SummaryInput = z.infer<typeof SummaryInput>;

// ---- Persisted records (camelCase) ----

export interface Exam {
  id: number;
  name: string;
  description: string | null;
  subjects: string[];
  timeLimitMin: number;
  passScore: number;
  createdAt: string;
}

export interface Question {
  id: number;
  examId: number;
  subject: string;
  type: QuestionType;
  question: string;
  choices: string[];
  answer: number | string;
  explanation: string;
  difficulty: Difficulty;
  sourceRef: string | null;
  createdBy: CreatedBy;
  createdAt: string;
}

export interface Material {
  id: number;
  examId: number;
  title: string;
  createdAt: string;
}

export interface Attempt {
  id: number;
  examId: number;
  mode: AttemptMode;
  startedAt: string;
  finishedAt: string | null;
  score: number | null;
  correct: number | null;
  total: number | null;
}

export interface AttemptAnswer {
  attemptId: number;
  questionId: number;
  selected: string | number | null;
  isCorrect: boolean;
  answeredAt: string;
}

export interface Summary {
  id: number;
  examId: number;
  title: string;
  markdown: string;
  createdAt: string;
}

export interface SubjectStat {
  subject: string;
  questionCount: number;
  answeredCount: number;
  /** 0..1 over all recorded answers in this subject, or null when none */
  correctRate: number | null;
}

export interface WrongAnswer {
  question: Question;
  lastSelected: string | number | null;
  answeredAt: string;
}
