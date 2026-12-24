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
  // Stats, the review queue and every week's done counts are independent reads: one round-trip wave.
  const [stats, reviewCount, doneByWeek] = await Promise.all([
    examId !== null ? getSubjectStats(db, userId, examId) : Promise.resolve([]),
    examId !== null ? reviewQueue(db, userId, examId, today).then((items) => items.length) : Promise.resolve(0),
    weeklyDoneCounts(db, examId, spans.map((span) => instantRange(span.start, span.end))),
  ]);
  const rateOf = new Map(stats.map((s) => [s.subject, s.correctRate]));
  // Subjects in certification order; a subject without a certification count still gets a share.
  const subjects = (cert?.subjects ?? []).map((s) => ({ name: s.name, questionCount: s.questionCount }));
  const normalCount = spans.filter((s) => s.kind === 'study').length;
  const weekly = weeklyQuestionTargets(remaining, normalCount);
  const weights = subjects.map((s) => subjectWeight(s.questionCount, rateOf.get(s.name) ?? null));

  const weeks: PlanWeek[] = [];
  let normalIndex = 0;
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    const weekDone = doneByWeek[i];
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

interface WeekDone {
  answered: number;
  mocks: number;
  bySubject: Map<string, number>;
}

/**
 * For each window [from, to) (in order): the distinct questions answered in it (in total and per subject), and the
 * finished mock exams. Two reads for all windows together, instead of two per window.
 */
async function weeklyDoneCounts(db: Db, examId: number | null, windows: { from: string; to: string }[]): Promise<WeekDone[]> {
  const empty = (): WeekDone => ({ answered: 0, mocks: 0, bySubject: new Map() });
  if (examId === null || windows.length === 0) return windows.map(empty);
  const from = windows.reduce((a, w) => (w.from < a ? w.from : a), windows[0].from);
  const to = windows.reduce((a, w) => (w.to > a ? w.to : a), windows[0].to);
  const [answers, mocks] = await Promise.all([
    all<{ question_id: number; subject: string; answered_at: string }>(
      db,
      `SELECT aa.question_id AS question_id, q.subject AS subject, aa.answered_at AS answered_at
         FROM attempt_answers aa
         JOIN attempts a ON a.id = aa.attempt_id
         JOIN questions q ON q.id = aa.question_id
        WHERE a.exam_id = ? AND aa.answered_at >= ? AND aa.answered_at < ?`,
      examId,
      from,
      to,
    ),
    all<{ finished_at: string }>(
      db,
      `SELECT finished_at FROM attempts
        WHERE exam_id = ? AND mode = 'mock' AND abandoned = 0 AND finished_at >= ? AND finished_at < ?`,
      examId,
      from,
      to,
    ),
  ]);
  return windows.map((w) => {
    // DISTINCT (question, subject) pairs answered inside the window, as one query per window would count them.
    const pairs = new Map<string, { subject: string }>();
    for (const r of answers) {
      if (r.answered_at < w.from || r.answered_at >= w.to) continue;
      pairs.set(`${r.question_id}|${r.subject}`, { subject: String(r.subject) });
    }
    const bySubject = new Map<string, number>();
    for (const { subject } of pairs.values()) bySubject.set(subject, (bySubject.get(subject) ?? 0) + 1);
    const finished = mocks.filter((m) => m.finished_at >= w.from && m.finished_at < w.to).length;
    return { answered: pairs.size, mocks: finished, bySubject };
  });
}
