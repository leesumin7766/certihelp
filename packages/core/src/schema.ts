import { z } from 'zod';
import { isIsoDate } from './date';

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export const QUESTION_TYPES = ['multiple_choice', 'short_answer'] as const;
export const CREATED_BY = ['mcp', 'api', 'import'] as const;
export const ATTEMPT_MODES = ['practice', 'mock'] as const;
/** What a run was for: the daily practice set, or a real-format mock (full or quick). NULL for ordinary runs. */
export const ATTEMPT_KINDS = ['daily', 'full', 'quick'] as const;
export type AttemptKind = (typeof ATTEMPT_KINDS)[number];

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
  /** The certification this study space is linked to (set when a goal creates it), or null. */
  certId: number | null;
  createdAt: string;
}

/** 'personal': the study space's own question. 'shared': from the certification's bank (admin-curated). */
export const QUESTION_SOURCES = ['personal', 'shared'] as const;
/** Shared questions only: draft and hidden are never visible to users. Personal questions are always 'published'. */
export const QUESTION_STATUSES = ['draft', 'published', 'hidden'] as const;
export const REPORT_REASONS = ['wrong_answer', 'typo', 'unclear', 'other'] as const;

export type QuestionSource = (typeof QUESTION_SOURCES)[number];
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];
export type ReportReason = (typeof REPORT_REASONS)[number];

export interface Question {
  id: number;
  /** The study space (personal questions). Null for shared questions. */
  examId: number | null;
  /** 'shared' rows carry the certification instead. */
  source: QuestionSource;
  /** The certification of a shared question (null for personal questions). */
  certId: number | null;
  status: QuestionStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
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
  /**
   * The pass judgement stored when the attempt finished (migration v10). Null for attempts finished before v10 and for
   * unfinished or abandoned ones: getAttemptResult judges those on the fly.
   */
  passed: boolean | null;
  /** Subjects that failed by 과락, stored with `passed`. Null when `passed` is null. */
  failedSubjects: string[] | null;
  /** The run's kind (migration v13), or null for ordinary practice and mock runs. */
  kind: AttemptKind | null;
  /** The time limit the run was given (a mock plan's time), or null: the study space's limit applies. */
  timeLimitMin: number | null;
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

/** A shared question as the admin bank shows it: the question plus how many open reports it has. */
export interface BankQuestion extends Question {
  openReports: number;
}

/** A reported question as the admin sees it. */
export interface QuestionReport {
  id: number;
  questionId: number;
  reason: ReportReason;
  comment: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  /** Count of open reports on the same question (including this one). */
  openReportsOnQuestion: number;
  question: Pick<Question, 'id' | 'subject' | 'question' | 'status' | 'certId'>;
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

// ---- Certification catalog, exam sessions, goals (migration v7) ----

export const CERT_SOURCES = ['qnet', 'manual'] as const;
export const SESSION_STAGES = ['written', 'practical', 'single'] as const;
export const GOAL_STATUSES = ['planned', 'applied', 'passed', 'failed'] as const;
/** open: 접수 중, upcoming: 접수 예정, closed: 접수 마감, ended: 시험 종료, unknown: 접수 일정 미정 */
export const REG_STATUSES = ['open', 'upcoming', 'closed', 'ended', 'unknown'] as const;

export type CertSource = (typeof CERT_SOURCES)[number];
export type SessionStage = (typeof SESSION_STAGES)[number];
export type GoalStatus = (typeof GOAL_STATUSES)[number];
export type RegStatus = (typeof REG_STATUSES)[number];

/** One subject of a written or practical exam. Names only where the subject list is known. */
export interface CertSubject {
  name: string;
  questionCount: number | null;
}

/** Pass rule: average score of all subjects, and the minimum score of each subject (과락). */
export interface PassRule {
  average: number;
  perSubjectMin: number;
}

export interface Certification {
  id: number;
  slug: string;
  name: string;
  category: string;
  organizer: string | null;
  grade: string | null;
  subjects: CertSubject[];
  questionCount: number | null;
  timeLimitMin: number | null;
  passRule: PassRule | null;
  officialUrl: string | null;
  source: CertSource;
  sourceCode: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A registration window (YYYY-MM-DD). Used for 추가 접수: a later window after the main one. */
export interface RegWindow {
  start: string;
  end: string;
}

export interface ExamSession {
  id: number;
  certId: number;
  year: number;
  round: number;
  stage: SessionStage;
  regStart: string | null;
  regEnd: string | null;
  examStart: string;
  examEnd: string | null;
  resultDate: string | null;
  source: CertSource;
  sourceUrl: string | null;
  checkedAt: string | null;
  /** Extra registration windows (추가 접수) reported by the sync; empty when there are none. */
  extraRegWindows: RegWindow[];
  /** Admin draft copied from last year: stored, but hidden from every user-facing list until it is saved. */
  isDraft: boolean;
}

/** An exam session with its certification (what the schedule pages show). */
export interface ScheduledSession extends ExamSession {
  cert: Pick<Certification, 'id' | 'slug' | 'name' | 'category' | 'organizer' | 'officialUrl'>;
  regStatus: RegStatus;
  /**
   * Identity in URLs, forms and React keys: the session id for a stored session ("12"), or
   * `pred:<certId>:<year>:<round>:<stage>` for a predicted one (see predict.ts).
   */
  key: string;
  /** True for a predicted round (computed from last year's schedule, never stored). `id` is negative then. */
  predicted: boolean;
  /** For a predicted round: the stored session of the previous year it was computed from. */
  basedOn: { year: number; sessionId: number } | null;
}

/** A notice that a goal's predicted date became the official one (shown once, then dismissed). */
export interface DateChangeNotice {
  from: string;
  to: string;
  sessionId: number;
  at: string;
}

export interface Goal {
  id: number;
  userId: string;
  certId: number;
  sessionId: number | null;
  targetDate: string;
  status: GoalStatus;
  examId: number | null;
  createdAt: string;
  /** Set while the goal waits for an official round: the predicted round it was made on (session_id is null then). */
  predYear: number | null;
  predRound: number | null;
  predStage: SessionStage | null;
  dateChangeNotice: DateChangeNotice | null;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `${max}자 이하로 입력하세요`)
    .nullish()
    .transform((v) => (v ? v : null));

const optionalUrl = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^https?:\/\/\S+$/.test(v), '출처·공식 주소는 http(s):// 로 시작해야 합니다');

const isoDateField = (label: string) =>
  z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || isIsoDate(v), `${label}: 날짜는 YYYY-MM-DD 형식이어야 합니다`);

export const CertificationInput = z.object({
  slug: z
    .string({ error: '슬러그(slug)를 입력하세요' })
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{0,59}$/, '슬러그는 영문 소문자·숫자·하이픈만 쓸 수 있습니다'),
  name: z.string().trim().min(1, '자격증 이름을 입력하세요').max(100, '자격증 이름은 100자 이하여야 합니다'),
  category: z.string().trim().min(1, '분야를 입력하세요').max(30).default('IT'),
  organizer: optionalText(100),
  grade: optionalText(30),
  subjects: z
    .array(
      z.object({
        name: z.string().trim().min(1, '과목 이름이 비어 있습니다'),
        questionCount: z.number().int().min(0).nullish().transform((v) => v ?? null),
      }),
    )
    .default([]),
  questionCount: z.number().int('문항 수는 정수여야 합니다').min(0).nullish().transform((v) => v ?? null),
  timeLimitMin: z.number().int('시험 시간은 정수(분)여야 합니다').min(1, '시험 시간은 1분 이상이어야 합니다').nullish().transform((v) => v ?? null),
  passRule: z
    .object({
      average: z.number().min(0).max(100),
      perSubjectMin: z.number().min(0).max(100),
    })
    .nullish()
    .transform((v) => v ?? null),
  officialUrl: optionalUrl,
  source: z.enum(CERT_SOURCES).default('manual'),
  sourceCode: optionalText(60),
});
/** Output of CertificationInput: what the repo stores. */
export type CertificationValues = z.output<typeof CertificationInput>;

/**
 * Exam session input. Dates are YYYY-MM-DD. Present dates must follow the order
 * reg_start ≤ reg_end ≤ exam_start ≤ exam_end ≤ result_date. source_url is required for manual entries.
 */
export const ExamSessionInput = z
  .object({
    year: z.number({ error: '연도를 입력하세요' }).int().min(2000, '연도는 2000 이상이어야 합니다').max(2100),
    round: z.number({ error: '회차를 입력하세요' }).int().min(1, '회차는 1 이상이어야 합니다').max(99),
    stage: z.enum(SESSION_STAGES).default('single'),
    regStart: isoDateField('접수 시작일'),
    regEnd: isoDateField('접수 마감일'),
    examStart: z
      .string({ error: '시험일을 입력하세요' })
      .trim()
      .refine((v) => isIsoDate(v), '시험일: 날짜는 YYYY-MM-DD 형식이어야 합니다'),
    examEnd: isoDateField('시험 종료일'),
    resultDate: isoDateField('합격 발표일'),
    source: z.enum(CERT_SOURCES).default('manual'),
    sourceUrl: optionalUrl,
  })
  .superRefine((s, ctx) => {
    const steps: [label: string, value: string | null][] = [
      ['접수 시작일', s.regStart],
      ['접수 마감일', s.regEnd],
      ['시험일', s.examStart],
      ['시험 종료일', s.examEnd],
      ['합격 발표일', s.resultDate],
    ];
    const present = steps.filter((p): p is [string, string] => p[1] !== null);
    for (let i = 1; i < present.length; i++) {
      const [prevLabel, prev] = present[i - 1];
      const [label, value] = present[i];
      if (value < prev) {
        ctx.addIssue({
          code: 'custom',
          path: [label],
          message: `${label}(${value})은 ${prevLabel}(${prev})보다 빠를 수 없습니다`,
        });
      }
    }
    if (s.source === 'manual' && !s.sourceUrl) {
      ctx.addIssue({
        code: 'custom',
        path: ['sourceUrl'],
        message: '출처 URL을 입력하세요 (직접 입력한 일정은 공식 공고 주소가 필요합니다)',
      });
    }
  });
export type ExamSessionValues = z.output<typeof ExamSessionInput>;

/** Goal creation: a session, or a custom target date when no session is chosen. */
export const GoalInput = z
  .object({
    certSlug: z.string({ error: '자격증을 선택하세요' }).trim().min(1, '자격증을 선택하세요'),
    sessionId: z.number().int().positive().nullish().transform((v) => v ?? null),
    /** A predicted round: "pred:<certId>:<year>:<round>:<stage>" (see predict.ts). */
    predictedKey: z
      .string()
      .trim()
      .regex(/^pred:\d+:\d{4}:\d+:(written|practical|single)$/, '예상 회차 형식이 올바르지 않습니다')
      .nullish()
      .transform((v) => v ?? null),
    targetDate: isoDateField('목표 날짜'),
    createStudySpace: z.boolean().default(true),
  })
  .superRefine((g, ctx) => {
    if (g.sessionId === null && g.predictedKey === null && g.targetDate === null) {
      ctx.addIssue({ code: 'custom', path: ['sessionId'], message: '시험 회차를 고르거나 목표 날짜를 입력하세요' });
    }
  });
export type GoalValues = z.output<typeof GoalInput>;

