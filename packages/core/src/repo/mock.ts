import { type Db } from '../db';
import { type Certification, type Exam } from '../schema';
import { getCertificationById } from './certifications';
import { getExam } from './exams';
import { all } from './util';
import { availableArgs, availableCond } from './questions';

/**
 * Real-format mock exams (docs/UX-REVIEW-2026-12.md #7). A plan says which questions a mock gets, in what order, and
 * how long it runs. Pure selection over the study space's available questions; nothing is written here.
 */

/** Unlinked study spaces: a full mock takes up to this many random questions. */
export const FULL_MOCK_COUNT = 100;
/** Unlinked study spaces: a quick mock takes this many random questions. */
export const QUICK_MOCK_COUNT = 20;
/** Linked study spaces: questions per subject in a quick mock. */
export const QUICK_PER_SUBJECT = 5;
/** A quick mock never gets less time than this. */
export const MIN_QUICK_MINUTES = 10;

export type MockKind = 'full' | 'quick';

export interface MockPlanSubject {
  subject: string;
  /** Questions the plan asks for in this subject (the certification's count, or quickPerSubject). */
  wanted: number;
  /** Available questions of this subject in the study space (personal and published shared). */
  available: number;
  /** Questions the plan picked: min(wanted, available). */
  picked: number;
}

export interface MockPlan {
  /** Question ids in the order the mock shows them: certification subject order, then random among ties. */
  questionIds: number[];
  /** Per certification subject. Empty for an unlinked study space (its questions are a random mix). */
  perSubject: MockPlanSubject[];
  timeLimitMin: number;
  kind: MockKind;
  /** True when the study space is linked to a certification with structured subjects. */
  linked: boolean;
}

export interface PoolRow {
  id: number;
  subject: string;
  answered: number;
}

/** Fisher–Yates shuffle with the given random source (Math.random by default). */
export function shuffle<T>(items: T[], random: () => number = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Minutes for a quick mock: the base time scaled by picked ÷ the full mock's total, never below MIN_QUICK_MINUTES. */
export function scaledMinutes(baseMin: number, picked: number, fullTotal: number): number {
  if (fullTotal <= 0) return Math.max(MIN_QUICK_MINUTES, baseMin);
  return Math.max(MIN_QUICK_MINUTES, Math.round((baseMin * picked) / fullTotal));
}

/**
 * The plan for a mock of this study space.
 *
 * Linked (the certification has subjects with questionCount): per subject in the certification's order, `questionCount`
 * questions (full) or `quickPerSubject` (quick), taken from the least-answered available questions, random among ties.
 * Full runs the certification's time limit; quick scales it by picked ÷ the full total (the sum of questionCount).
 *
 * Unlinked: full is up to FULL_MOCK_COUNT random available questions with the study space's time limit; quick is
 * QUICK_MOCK_COUNT random questions with the time scaled by picked ÷ FULL_MOCK_COUNT.
 */
/** What a mock plan is built from: the exam, its certification and every available question with its answer count. */
export interface MockInputs {
  exam: Exam;
  cert: Certification | null;
  pool: PoolRow[];
}

/** Reads the inputs of mock plans once, so several plans of one study space (full and quick) share the reads. */
export async function loadMockInputs(db: Db, userId: string, examId: number): Promise<MockInputs> {
  // The exam and the question pool are independent: one round-trip wave. The certification follows the exam.
  const [exam, pool] = await Promise.all([
    getExam(db, userId, examId),
    // Every available question with how many times this study space has answered it (least-answered first in planMock).
    all<PoolRow>(
      db,
      `SELECT q.id AS id, q.subject AS subject,
              (SELECT COUNT(*) FROM attempt_answers aa JOIN attempts a ON a.id = aa.attempt_id
                WHERE aa.question_id = q.id AND a.exam_id = ?) AS answered
         FROM questions q
        WHERE ${availableCond('?')}`,
      examId,
      ...availableArgs(examId),
    ),
  ]);
  if (!exam) throw new Error(`exam not found: ${examId}`);
  const cert = exam.certId !== null ? await getCertificationById(db, exam.certId) : null;
  return { exam, cert, pool };
}

export async function buildMockPlan(
  db: Db,
  userId: string,
  examId: number,
  kind: MockKind,
  quickPerSubject: number = QUICK_PER_SUBJECT,
): Promise<MockPlan> {
  return planMock(await loadMockInputs(db, userId, examId), kind, quickPerSubject);
}

/** The plan itself, from loaded inputs (no reads). Random choices use Math.random unless one is passed in. */
export function planMock(
  { exam, cert, pool }: MockInputs,
  kind: MockKind,
  quickPerSubject: number = QUICK_PER_SUBJECT,
): MockPlan {
  const structured = (cert?.subjects ?? []).filter((s) => (s.questionCount ?? 0) > 0);
  const baseMin = cert?.timeLimitMin ?? exam.timeLimitMin;
  const byLeastAnswered = (items: PoolRow[]) =>
    // shuffle first, then a stable sort on the answer count: ties stay in random order
    shuffle(items).sort((a, b) => Number(a.answered) - Number(b.answered));

  if (structured.length > 0) {
    const fullTotal = structured.reduce((sum, s) => sum + (s.questionCount ?? 0), 0);
    const perSubject: MockPlanSubject[] = [];
    const questionIds: number[] = [];
    for (const s of structured) {
      const wanted = kind === 'full' ? (s.questionCount ?? 0) : quickPerSubject;
      const items = pool.filter((q) => q.subject === s.name);
      const picked = byLeastAnswered(items).slice(0, wanted);
      perSubject.push({ subject: s.name, wanted, available: items.length, picked: picked.length });
      questionIds.push(...picked.map((q) => Number(q.id)));
    }
    // Questions of a subject the certification does not list (for example a shared question of another subject name)
    // are not dropped: they follow the certification's subjects, in name order.
    const certNames = new Set(structured.map((s) => s.name));
    const extra = [...new Set(pool.map((q) => q.subject))].filter((name) => !certNames.has(name)).sort((a, b) => a.localeCompare(b));
    for (const subject of extra) {
      const items = pool.filter((q) => q.subject === subject);
      const wanted = kind === 'full' ? items.length : quickPerSubject;
      const picked = byLeastAnswered(items).slice(0, wanted);
      perSubject.push({ subject, wanted, available: items.length, picked: picked.length });
      questionIds.push(...picked.map((q) => Number(q.id)));
    }
    const pickedTotal = questionIds.length;
    const timeLimitMin = kind === 'full' ? baseMin : scaledMinutes(baseMin, pickedTotal, fullTotal);
    return { questionIds, perSubject, timeLimitMin, kind, linked: true };
  }

  const wantedTotal = kind === 'full' ? FULL_MOCK_COUNT : QUICK_MOCK_COUNT;
  const chosen = shuffle(pool).slice(0, wantedTotal);
  const timeLimitMin = kind === 'full' ? exam.timeLimitMin : scaledMinutes(exam.timeLimitMin, chosen.length, FULL_MOCK_COUNT);
  return {
    questionIds: chosen.map((q) => Number(q.id)),
    perSubject: [],
    timeLimitMin,
    kind,
    linked: false,
  };
}

/** The subjects of a plan that asked for more questions than the study space has (the 문제 부족 note). */
export function shortSubjects(plan: MockPlan): MockPlanSubject[] {
  return plan.perSubject.filter((p) => p.available < p.wanted);
}
