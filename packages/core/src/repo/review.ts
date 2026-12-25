import { type Db } from '../db';
import { addDays, daysBetween, seoulDateOf, todayInSeoul } from '../date';
import { getCertificationById } from './certifications';
import { getExam } from './exams';
import { getSubjectStats, MIN_WEAK_ANSWERS } from './attempts';
import { all, assertExam, checkedAll } from './util';
import { availableArgs, availableCond } from './questions';

/**
 * Spaced review and the daily practice set (docs/UX-REVIEW-2026-12.md #9). Everything here is computed from the study
 * space's answer history; nothing is stored except the attempt that a daily set creates (attempts.kind = 'daily').
 * Dates are Seoul calendar dates (YYYY-MM-DD).
 */

/** A correct answer after a wrong one: the next review comes this many days after the latest answer, by streak length. */
export const RECHECK_GAP_DAYS: Record<1 | 2, number> = { 1: 3, 2: 7 };
/** A streak of this many correct answers since the last wrong one means the question is mastered (not in the queue). */
export const MASTERED_STREAK = 3;
/** Daily set size, and the share of it that may be review items (50%) and weak-subject items (30%). */
export const DAILY_SET_SIZE = 20;
const REVIEW_SHARE = 0.5;
const WEAK_SHARE = 0.3;

/** One recorded answer of a question, oldest first: whether it was right, and its Seoul date. */
export interface AnswerPoint {
  isCorrect: boolean;
  answeredOn: string;
}

export interface ReviewState {
  reason: 'wrong' | 'recheck';
  /** The Seoul date the review falls due. */
  dueOn: string;
}

/**
 * The review state of one question from its answer history (oldest first). Pure.
 *  - latest answer wrong: due the day after it;
 *  - latest answer right after an earlier wrong one: streak 1 → due +3 days, streak 2 → +7 days, 3 or more → mastered;
 *  - never wrong, or no answers: not in the queue.
 */
export function reviewState(history: AnswerPoint[]): ReviewState | null {
  if (history.length === 0) return null;
  const last = history[history.length - 1];
  if (!last.isCorrect) return { reason: 'wrong', dueOn: addDays(last.answeredOn, 1) };
  if (!history.some((h) => !h.isCorrect)) return null;
  let streak = 0;
  for (let i = history.length - 1; i >= 0 && history[i].isCorrect; i--) streak++;
  if (streak >= MASTERED_STREAK) return null;
  return { reason: 'recheck', dueOn: addDays(last.answeredOn, RECHECK_GAP_DAYS[streak as 1 | 2]) };
}

export interface ReviewItem {
  questionId: number;
  subject: string;
  reason: 'wrong' | 'recheck';
  dueOn: string;
  /** Days between dueOn and today (0 = due today). */
  overdueDays: number;
}

interface BankQuestion {
  id: number;
  subject: string;
}

interface HistoryRow {
  question_id: number;
  subject: string;
  is_correct: number;
  answered_at: string;
}

/** Every available question of the study space, and each one's answer history (oldest first). */
async function loadHistory(db: Db, userId: string, examId: number): Promise<{
  bank: BankQuestion[];
  byQuestion: Map<number, { subject: string; history: AnswerPoint[] }>;
}> {
  // The ownership check, the bank and the history are independent: one round-trip wave.
  const [, bankRows, rows] = await Promise.all([
    assertExam(db, userId, examId),
    all<{ id: number; subject: string }>(
      db,
      `SELECT q.id AS id, q.subject AS subject FROM questions q WHERE ${availableCond('?')} ORDER BY q.id`,
      ...availableArgs(examId),
    ),
    all<HistoryRow>(
      db,
      `SELECT aa.question_id AS question_id, q.subject AS subject, aa.is_correct AS is_correct, aa.answered_at AS answered_at
         FROM attempt_answers aa
         JOIN attempts a ON a.id = aa.attempt_id
         JOIN questions q ON q.id = aa.question_id
        WHERE a.exam_id = ? AND ${availableCond('?')}
        ORDER BY aa.question_id, aa.seq`,
      examId,
      ...availableArgs(examId),
    ),
  ]);
  const bank = bankRows.map((r) => ({ id: Number(r.id), subject: String(r.subject) }));
  const byQuestion = new Map<number, { subject: string; history: AnswerPoint[] }>();
  for (const r of rows) {
    const qid = Number(r.question_id);
    let entry = byQuestion.get(qid);
    if (!entry) {
      entry = { subject: String(r.subject), history: [] };
      byQuestion.set(qid, entry);
    }
    entry.history.push({ isCorrect: Number(r.is_correct) === 1, answeredOn: seoulDateOf(String(r.answered_at)) });
  }
  return { bank, byQuestion };
}

/**
 * The questions due for review today or earlier, most overdue first (ties: question id). Never-answered questions are not
 * in the queue. Answers come from this study space only.
 */
export async function reviewQueue(db: Db, userId: string, examId: number, today: string): Promise<ReviewItem[]> {
  const { byQuestion } = await loadHistory(db, userId, examId);
  return queueFrom(byQuestion, today);
}

function queueFrom(
  byQuestion: Map<number, { subject: string; history: AnswerPoint[] }>,
  today: string,
): ReviewItem[] {
  const items: ReviewItem[] = [];
  for (const [questionId, { subject, history }] of byQuestion) {
    const state = reviewState(history);
    if (!state || state.dueOn > today) continue;
    items.push({ questionId, subject, reason: state.reason, dueOn: state.dueOn, overdueDays: daysBetween(state.dueOn, today) });
  }
  return items.sort((a, b) => b.overdueDays - a.overdueDays || a.questionId - b.questionId);
}

/** 32-bit FNV-1a. Used as the seeded sort key of the daily set. */
export function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export interface DailySet {
  /** The question ids in set order: review, weak subjects, new questions, then anything else. */
  questionIds: number[];
  breakdown: { review: number; weak: number; fresh: number; other: number };
}

/**
 * Today's practice set for a study space. At most half of it is due review items (most overdue first); then questions
 * from the weakest subjects (lowest correct rate with at least MIN_WEAK_ANSWERS answers, at most 30%); then questions
 * never answered here, spread across the certification's subjects in order; then anything else. No question appears twice.
 * The choice inside each group is a hash of `${userId}:${examId}:${today}` and the question id, so the same day gives the
 * same set.
 */
export async function buildDailySet(
  db: Db,
  userId: string,
  examId: number,
  today: string,
  size: number = DAILY_SET_SIZE,
): Promise<DailySet> {
  // The exam, the answer history and the subject stats are independent: one round-trip wave. The certification follows.
  const [exam, history, subjectStats] = await Promise.all([
    getExam(db, userId, examId),
    loadHistory(db, userId, examId),
    getSubjectStats(db, userId, examId),
  ]);
  if (!exam) throw new Error(`exam not found: ${examId}`);
  const cert = exam.certId !== null ? await getCertificationById(db, exam.certId) : null;
  const subjectOrder = cert ? cert.subjects.map((s) => s.name) : exam.subjects;
  const rank = (qid: number) => hash32(`${userId}:${examId}:${today}:${qid}`);
  const subjectRank = (name: string) => {
    const i = subjectOrder.indexOf(name);
    return i === -1 ? subjectOrder.length : i;
  };

  const { bank, byQuestion } = history;
  const picked = new Set<number>();
  const review: number[] = [];
  const weak: number[] = [];
  const fresh: number[] = [];
  const other: number[] = [];

  // 1. Due review items, most overdue first, at most half the set.
  const reviewCap = Math.floor(size * REVIEW_SHARE);
  for (const item of queueFrom(byQuestion, today)) {
    if (review.length >= reviewCap) break;
    review.push(item.questionId);
    picked.add(item.questionId);
  }

  // 2. Weakest subjects (lowest correct rate, enough answers), at most 30%. Answered questions only; a wrong last answer first.
  const weakCap = Math.floor(size * WEAK_SHARE);
  const weakSubjects = subjectStats
    .filter((s) => s.correctRate !== null && s.answeredCount >= MIN_WEAK_ANSWERS)
    .sort((a, b) => (a.correctRate ?? 0) - (b.correctRate ?? 0) || a.subject.localeCompare(b.subject));
  for (const ws of weakSubjects) {
    const pool = bank
      .filter((q) => q.subject === ws.subject && !picked.has(q.id) && byQuestion.has(q.id))
      .sort((a, b) => {
        const lastWrong = (id: number) => (byQuestion.get(id)!.history.at(-1)?.isCorrect === false ? 0 : 1);
        return lastWrong(a.id) - lastWrong(b.id) || rank(a.id) - rank(b.id);
      });
    for (const q of pool) {
      if (weak.length >= weakCap || review.length + weak.length >= size) break;
      weak.push(q.id);
      picked.add(q.id);
    }
  }

  // 3. Never answered here, round-robin across the subjects in certification order.
  const freshBySubject = new Map<string, number[]>();
  for (const q of bank) {
    if (byQuestion.has(q.id) || picked.has(q.id)) continue;
    const list = freshBySubject.get(q.subject) ?? [];
    list.push(q.id);
    freshBySubject.set(q.subject, list);
  }
  const freshSubjects = [...freshBySubject.keys()].sort((a, b) => subjectRank(a) - subjectRank(b) || a.localeCompare(b));
  for (const s of freshSubjects) freshBySubject.set(s, freshBySubject.get(s)!.sort((a, b) => rank(a) - rank(b)));
  let progressed = true;
  while (progressed && review.length + weak.length + fresh.length < size) {
    progressed = false;
    for (const s of freshSubjects) {
      const list = freshBySubject.get(s)!;
      if (list.length === 0) continue;
      if (review.length + weak.length + fresh.length >= size) break;
      fresh.push(list.shift()!);
      progressed = true;
    }
  }

  // 4. Anything else that is available and not yet in the set (answered before, not due), by hash order.
  const rest = bank.filter((q) => !picked.has(q.id) && !fresh.includes(q.id)).map((q) => q.id).sort((a, b) => rank(a) - rank(b));
  for (const id of rest) {
    if (review.length + weak.length + fresh.length + other.length >= size) break;
    other.push(id);
  }

  return {
    questionIds: [...review, ...weak, ...fresh, ...other],
    breakdown: { review: review.length, weak: weak.length, fresh: fresh.length, other: other.length },
  };
}

/**
 * Whether a daily set of this study space was finished on the given Seoul date (an attempt with kind 'daily', finished and
 * not abandoned). Used for the 오늘의 연습 완료 state.
 */
export async function dailySetDoneOn(db: Db, userId: string, examId: number, today: string = todayInSeoul()): Promise<boolean> {
  const from = new Date(`${today}T00:00:00+09:00`).toISOString();
  const to = new Date(`${addDays(today, 1)}T00:00:00+09:00`).toISOString();
  const r = await checkedAll<{ c: number }>(
    db,
    userId,
    examId,
    `SELECT COUNT(*) AS c FROM attempts
      WHERE exam_id = ? AND kind = 'daily' AND abandoned = 0 AND finished_at IS NOT NULL
        AND finished_at >= ? AND finished_at < ?`,
    examId,
    from,
    to,
  );
  return Number(r[0]?.c ?? 0) > 0;
}
