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

/** Partial update: every field optional, same rules as ExamInput. Omitted fields keep their stored value. */
export const ExamPatch = z.object({
  name: z.string().trim().min(1, 'name is required').max(100, 'name must be at most 100 characters').optional(),
  description: z.string().trim().optional(),
  subjects: z.array(z.string().trim().min(1, 'subject must not be empty')).optional(),
  timeLimitMin: z.number().int().positive().optional(),
  passScore: z.number().int().min(0).max(100).optional(),
});
export type ExamPatch = z.input<typeof ExamPatch>;

// ---- Question ----

// Question rejection reasons are Korean and always start with the field name ("answer: ...").
// Explicit messages below cover the common cases; koreanIssue() maps zod's built-in issues.

const RawQuestion = z.object({
  subject: z.string().trim().min(1, 'subject: 과목이 비어 있습니다'),
  type: z.enum(QUESTION_TYPES, { error: 'type: multiple_choice 또는 short_answer여야 합니다' }),
  question: z.string().trim().min(1, 'question: 문제 내용이 비어 있습니다'),
  choices: z.array(z.string()).optional(),
  answer: z.unknown().refine((v) => v !== undefined, 'answer: 정답(answer)이 없습니다'),
  explanation: z.string().default(''),
  difficulty: z
    .enum(DIFFICULTIES, { error: 'difficulty: easy, medium, hard 중 하나여야 합니다' })
    .default('medium'),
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
  if (q.answer === undefined) return; // reported once by the `answer` refine above
  if (q.type === 'multiple_choice') {
    if (!q.choices) {
      ctx.addIssue({ code: 'custom', message: 'choices: 객관식 문제에는 보기(choices)가 필요합니다', path: ['choices'] });
      return;
    }
    const n = q.choices.length;
    if (n < 2 || n > 6) {
      ctx.addIssue({ code: 'custom', message: `choices: 객관식 보기는 2~6개여야 합니다 (현재 ${n}개)`, path: ['choices'] });
      return;
    }
    q.choices.forEach((c, i) => {
      if (c.trim() === '') ctx.addIssue({ code: 'custom', message: `choices[${i}]: 보기 내용이 비어 있습니다`, path: ['choices', i] });
    });
    let a: unknown = q.answer;
    if (typeof a === 'string' && /^\s*\d+\s*$/.test(a)) a = Number(a);
    if (typeof a !== 'number' || !Number.isInteger(a)) {
      ctx.addIssue({ code: 'custom', message: 'answer: 객관식 정답은 보기 번호(0부터 시작하는 정수)여야 합니다', path: ['answer'] });
    } else if (a < 0 || a > n - 1) {
      ctx.addIssue({ code: 'custom', message: `answer: 정답 번호(${a})가 보기 범위(0-${n - 1})를 벗어났습니다`, path: ['answer'] });
    }
  } else {
    if (typeof q.answer !== 'string' || q.answer.trim() === '') {
      ctx.addIssue({ code: 'custom', message: 'answer: 주관식 정답은 비어 있지 않은 문자열이어야 합니다', path: ['answer'] });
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

/** The subset of a zod issue that koreanIssue() reads. */
interface IssueLike {
  code: string;
  path?: readonly PropertyKey[];
  input?: unknown;
  expected?: unknown;
  origin?: unknown;
  minimum?: unknown;
  maximum?: unknown;
  inclusive?: unknown;
  values?: unknown;
}

const TYPE_KO: Record<string, string> = {
  string: '문자열',
  number: '숫자',
  boolean: '참/거짓 값',
  array: '배열',
  object: '객체',
  int: '정수',
};

/** "answer", "choices[2]": the field the issue points at, or '' for the whole item. */
function fieldLabel(path: readonly PropertyKey[] | undefined): string {
  return (path ?? []).map((p, i) => (typeof p === 'number' ? `[${p}]` : i === 0 ? String(p) : `.${String(p)}`)).join('');
}

/** Korean message for zod's built-in issue codes (missing field, wrong type, range, enum). */
export function koreanIssue(iss: IssueLike): string {
  const label = fieldLabel(iss.path);
  const pre = label ? `${label}: ` : '문제 항목: ';
  switch (iss.code) {
    case 'invalid_type':
      if (iss.input === undefined) return `${pre}필수 항목입니다`;
      return `${pre}${TYPE_KO[String(iss.expected)] ?? String(iss.expected)} 형식이어야 합니다`;
    case 'too_small':
      if (iss.origin === 'string') return Number(iss.minimum) <= 1 ? `${pre}비어 있습니다` : `${pre}${iss.minimum}자 이상이어야 합니다`;
      if (iss.origin === 'array') return `${pre}${iss.minimum}개 이상이어야 합니다`;
      return iss.inclusive === false ? `${pre}${iss.minimum}보다 커야 합니다` : `${pre}${iss.minimum} 이상이어야 합니다`;
    case 'too_big':
      if (iss.origin === 'string') return `${pre}${iss.maximum}자 이하여야 합니다`;
      if (iss.origin === 'array') return `${pre}${iss.maximum}개 이하여야 합니다`;
      return iss.inclusive === false ? `${pre}${iss.maximum}보다 작아야 합니다` : `${pre}${iss.maximum} 이하여야 합니다`;
    case 'invalid_value':
      return `${pre}허용되지 않은 값입니다 (허용: ${(iss.values as unknown[] | undefined)?.map(String).join(', ') ?? ''})`;
    default:
      return `${pre}올바르지 않은 값입니다`;
  }
}

/** Validates one raw question (any AI client's JSON). Never throws. */
export function validateQuestion(raw: unknown): { ok: true; value: QuestionInput } | { ok: false; error: string } {
  // Per-parse error map: applies only to this call, so other schemas keep zod's wording.
  const r = QuestionInput.safeParse(raw, { error: (iss) => koreanIssue(iss as IssueLike) });
  if (r.success) return { ok: true, value: r.data };
  // Messages already carry the field name, so join them as-is (no path prefix).
  return { ok: false, error: r.error.issues.map((i) => i.message).join('; ') };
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
  /** Abandoned attempts are finished without a score; their answers still count in stats. */
  abandoned: boolean;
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

/** A Better Auth account, as the core helpers expose it (no password or session data). */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
}
