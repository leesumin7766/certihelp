import { type Db } from '../db';
import { addDays, daysBetween, todayInSeoul } from '../date';
import { goalTarget } from '../progress';
import { getCertificationById } from './certifications';
import { getSubjectStats } from './attempts';
import { all } from './util';
import { listGoals } from './goals';
import { reviewQueue } from './review';

/**
 * Weekly study plan of a goal (docs/UX-REVIEW-2026-12.md #9). Stateless: nothing is stored, the plan is recomputed from
 * the goal, the certification and the attempts. Weeks run Monday to Sunday in Seoul time.
 */

/** Questions per normal week are measured against the goal's target (see goalTarget). */
export const WEAK_RATE = 0.6;
export const WEAK_WEIGHT = 1.5;
/** The last weeks before the exam: two full mock exams and the review queue. One such week when the plan is short. */
export const FINAL_MOCKS = 2;

export type WeekKind = 'study' | 'final';

export interface PlanWeek {
  /** 0 = the current week. */
  index: number;
  /** Monday, YYYY-MM-DD (Seoul). */
  start: string;
  /** Sunday, YYYY-MM-DD (Seoul). */
  end: string;
  /** "1주차 12.21~12.27". */
  label: string;
  kind: WeekKind;
  /** The current week (today falls in it). */
  current: boolean;
  /** Question targets per subject for this week (empty in final weeks). */
  targets: { subject: string; questions: number; done: number }[];
  /** Full mock exams to take this week (final weeks only). */
  mockTarget: number;
  /** Review items due in the final weeks (the queue as it is now). */
  reviewTarget: number;
  /** What the week already holds: distinct questions answered in it, finished mock exams. */
  done: { answered: number; mocks: number };
}

export interface StudyPlan {
  goal: { id: number; targetDate: string; daysLeft: number; certName: string; examId: number | null };
  status: 'ok' | 'past';
  /** Shown when there is no plan (the goal date has passed). */
  message: string | null;
  /** The progress target of the goal and what is still missing for it. */
  target: number;
  answered: number;
  remaining: number;
  weeks: PlanWeek[];
}

/** Monday of the week (Mon–Sun) that contains the date. */
export function mondayOf(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

/** "MM.DD" of a YYYY-MM-DD date. */
export function shortDate(date: string): string {
  return `${date.slice(5, 7)}.${date.slice(8, 10)}`;
}

export interface WeekSpan {
  start: string;
  end: string;
  kind: WeekKind;
}

/**
 * The weeks of a plan, from the current week up to the week before the target date's week (the exam week itself is not
 * a plan week). The last two are final weeks (one when there are at most three). A goal within seven days gets a
 * single final week. Empty when the target date is before today.
 */
export function planWeeks(today: string, targetDate: string): WeekSpan[] {
  if (targetDate < today) return [];
  const current = mondayOf(today);
  if (daysBetween(today, targetDate) <= 7) {
    return [{ start: current, end: addDays(current, 6), kind: 'final' }];
  }
  const total = Math.round(daysBetween(current, mondayOf(targetDate)) / 7);
  if (total <= 0) return [{ start: current, end: addDays(current, 6), kind: 'final' }];
  const finalCount = total <= 3 ? 1 : 2;
  return Array.from({ length: total }, (_, i) => {
    const start = addDays(current, 7 * i);
    return { start, end: addDays(start, 6), kind: i >= total - finalCount ? ('final' as const) : ('study' as const) };
  });
}

/**
 * Question targets per normal week: each week takes ceil(remaining ÷ remaining normal weeks), so the targets add up to
 * exactly the remaining number of questions.
 */
export function weeklyQuestionTargets(remaining: number, normalWeeks: number): number[] {
  const out: number[] = [];
  let left = Math.max(0, remaining);
  for (let i = 0; i < normalWeeks; i++) {
    const t = Math.ceil(left / (normalWeeks - i));
    out.push(t);
    left -= t;
  }
  return out;
}

/** Splits a total over weights so the parts add up exactly to the total (largest remainder). */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total <= 0 || sum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const parts = raw.map((r) => Math.floor(r));
  let rest = total - parts.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; rest > 0; k++, rest--) parts[order[k % order.length].i]++;
  return parts;
}

/** The subject weight: its question count, ×1.5 when the correct rate is below 60% (a weak subject gets more). */
export function subjectWeight(questionCount: number | null | undefined, correctRate: number | null): number {
  const base = questionCount && questionCount > 0 ? questionCount : 1;
  return correctRate !== null && correctRate < WEAK_RATE ? base * WEAK_WEIGHT : base;
}

/** Seoul-day bounds of a week as ISO instants, for comparing with stored answered_at / finished_at. */
function instantRange(start: string, end: string): { from: string; to: string } {
  return {
    from: new Date(`${start}T00:00:00+09:00`).toISOString(),
    to: new Date(`${addDays(end, 1)}T00:00:00+09:00`).toISOString(),
  };
}

/**
 * The plan of the user's goal. Null when the goal does not exist or belongs to another user. A goal whose date has passed
 * gets status 'past' and no weeks.
 */
export async function buildStudyPlan(db: Db, userId: string, goalId: number, today: string = todayInSeoul()): Promise<StudyPlan | null> {
  const goal = (await listGoals(db, userId, today)).find((g) => g.id === goalId);
  if (!goal) return null;
  const cert = await getCertificationById(db, goal.certId);
  const target = goalTarget(cert?.questionCount ?? null);
  const answered = goal.answeredCount;
  const remaining = Math.max(0, target - answered);
  const base = {
    goal: { id: goal.id, targetDate: goal.targetDate, daysLeft: goal.daysLeft, certName: goal.cert.name, examId: goal.examId },
    target,
    answered,
    remaining,
  };
  const spans = planWeeks(today, goal.targetDate);
  if (goal.targetDate < today) {
    return { ...base, status: 'past', message: '목표 날짜가 지났습니다. 다음 회차로 목표를 새로 등록해 주세요.', weeks: [] };
  }

  const examId = goal.examId;
  const stats = examId !== null ? await getSubjectStats(db, userId, examId) : [];
  const rateOf = new Map(stats.map((s) => [s.subject, s.correctRate]));
  // Subjects in certification order; a subject without a certification count still gets a share.
  const subjects = (cert?.subjects ?? []).map((s) => ({ name: s.name, questionCount: s.questionCount }));
  const normalCount = spans.filter((s) => s.kind === 'study').length;
  const weekly = weeklyQuestionTargets(remaining, normalCount);
  const weights = subjects.map((s) => subjectWeight(s.questionCount, rateOf.get(s.name) ?? null));
  const reviewCount = examId !== null ? (await reviewQueue(db, userId, examId, today)).length : 0;

  const weeks: PlanWeek[] = [];
  let normalIndex = 0;
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    const { from, to } = instantRange(span.start, span.end);
    const weekDone = await weekDoneCounts(db, examId, from, to);
    const isStudy = span.kind === 'study';
    const weekTotal = isStudy ? weekly[normalIndex++] ?? 0 : 0;
    const shares = allocate(weekTotal, weights);
    weeks.push({
      index: i,
      start: span.start,
      end: span.end,
      label: `${i + 1}주차 ${shortDate(span.start)}~${shortDate(span.end)}`,
      kind: span.kind,
      current: today >= span.start && today <= span.end,
      targets: isStudy
        ? subjects.map((s, k) => ({
            subject: s.name,
            questions: shares[k],
            done: weekDone.bySubject.get(s.name) ?? 0,
          }))
        : [],
      mockTarget: isStudy ? 0 : FINAL_MOCKS,
      reviewTarget: isStudy ? 0 : reviewCount,
      done: { answered: weekDone.answered, mocks: weekDone.mocks },
    });
  }
  return { ...base, status: 'ok', message: null, weeks };
}

/** Distinct questions answered in the week (in total and per subject), and finished mock exams of the week. */
async function weekDoneCounts(
  db: Db,
  examId: number | null,
  from: string,
  to: string,
): Promise<{ answered: number; mocks: number; bySubject: Map<string, number> }> {
  if (examId === null) return { answered: 0, mocks: 0, bySubject: new Map() };
  const rows = await all<{ question_id: number; subject: string }>(
    db,
    `SELECT DISTINCT aa.question_id AS question_id, q.subject AS subject
       FROM attempt_answers aa
       JOIN attempts a ON a.id = aa.attempt_id
       JOIN questions q ON q.id = aa.question_id
      WHERE a.exam_id = ? AND aa.answered_at >= ? AND aa.answered_at < ?`,
    examId,
    from,
    to,
  );
  const bySubject = new Map<string, number>();
  for (const r of rows) bySubject.set(String(r.subject), (bySubject.get(String(r.subject)) ?? 0) + 1);
  const mocks = await all<{ c: number }>(
    db,
    `SELECT COUNT(*) AS c FROM attempts
      WHERE exam_id = ? AND mode = 'mock' AND abandoned = 0 AND finished_at >= ? AND finished_at < ?`,
    examId,
    from,
    to,
  );
  return { answered: rows.length, mocks: Number(mocks[0]?.c ?? 0), bySubject };
}
