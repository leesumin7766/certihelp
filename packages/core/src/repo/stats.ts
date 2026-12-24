import { type Db } from '../db';
import { addDays, seoulDateOf } from '../date';
import { all, get } from './util';
import { availableCond, visibleToUserCond } from './questions';

export interface DayStat {
  /** Seoul date, YYYY-MM-DD */
  date: string;
  answered: number;
  correct: number;
  /** 0..1, or null when nothing was answered that day */
  correctRate: number | null;
}

export interface WeakSubject {
  subject: string;
  answered: number;
  correctRate: number;
}

export interface DashboardStats {
  /** The last 7 Seoul days, oldest first, ending today. */
  days: DayStat[];
  totalAnswered: number;
  totalQuestions: number;
  /** Lowest correct rate first, subjects with at least MIN_SUBJECT_ANSWERS answers, at most 3. */
  weakSubjects: WeakSubject[];
  /** Questions whose most recent answer is wrong (the 오답노트 count). */
  wrongCount: number;
  /** Wrong-note counts per study space, largest first (only spaces with at least one wrong note). */
  wrongByExam: { examId: number; name: string; count: number }[];
}

export const MIN_SUBJECT_ANSWERS = 5;
const WEEK_DAYS = 7;

/**
 * Learning statistics of one user across all their study spaces. Days are Seoul dates, so the chart matches what the
 * user sees on their calendar. Answers count each recorded answer (a question answered in several attempts counts each
 * time), and the wrong-note count uses each question's most recent answer, as the 오답노트 page does.
 */
export async function getDashboardStats(db: Db, userId: string, today: string): Promise<DashboardStats> {
  const windowStart = addDays(today, -(WEEK_DAYS - 1));
  // Seoul midnight of the first day, as the UTC ISO string stored in answered_at (sorts lexicographically).
  const fromIso = new Date(`${windowStart}T00:00:00+09:00`).toISOString();

  // The five reads below are independent: they run as one round-trip wave.
  const [recent, subjects, totalAnswered, totalQuestions, wrong] = await Promise.all([
    all<{ answered_at: string; is_correct: number }>(
      db,
      `SELECT aa.answered_at, aa.is_correct
         FROM attempt_answers aa
         JOIN attempts a ON a.id = aa.attempt_id
         JOIN exams e ON e.id = a.exam_id
        WHERE e.user_id = ? AND aa.answered_at >= ?`,
      userId,
      fromIso,
    ),
    all<{ subject: string; answered: number; correct: number }>(
      db,
      `SELECT q.subject AS subject, COUNT(*) AS answered, SUM(aa.is_correct) AS correct
         FROM attempt_answers aa
         JOIN attempts a ON a.id = aa.attempt_id
         JOIN exams e ON e.id = a.exam_id
         JOIN questions q ON q.id = aa.question_id
        WHERE e.user_id = ?
        GROUP BY q.subject`,
      userId,
    ),
    get<{ n: number }>(
      db,
      `SELECT COUNT(*) AS n FROM attempt_answers aa JOIN attempts a ON a.id = aa.attempt_id
         JOIN exams e ON e.id = a.exam_id WHERE e.user_id = ?`,
      userId,
    ),
    // Bank size: every question the user can read (their personal questions and the published shared ones of their
    // certifications), each counted once.
    get<{ n: number }>(
      db,
      `SELECT COUNT(*) AS n FROM questions q WHERE ${visibleToUserCond('q')}`,
      userId,
      userId,
    ),
    // Most recent answer per question, taken within each study space (a shared question answered in two spaces is
    // wrong in one and right in the other). Hidden questions are left out, as on the 오답노트 page.
    all<{ exam_id: number; name: string; n: number }>(
      db,
      `SELECT e.id AS exam_id, e.name AS name, COUNT(*) AS n
         FROM attempt_answers aa
         JOIN attempts a ON a.id = aa.attempt_id
         JOIN exams e ON e.id = a.exam_id
         JOIN questions q ON q.id = aa.question_id
        WHERE e.user_id = ?
          AND aa.is_correct = 0
          AND ${availableCond('a.exam_id')}
          AND aa.seq = (
            SELECT MAX(x.seq) FROM attempt_answers x JOIN attempts b ON b.id = x.attempt_id
             WHERE x.question_id = aa.question_id AND b.exam_id = a.exam_id
          )
        GROUP BY e.id, e.name
        ORDER BY n DESC, e.id`,
      userId,
    ),
  ]);
  const buckets = new Map<string, { answered: number; correct: number }>();
  for (const r of recent) {
    const date = seoulDateOf(r.answered_at);
    const b = buckets.get(date) ?? { answered: 0, correct: 0 };
    b.answered += 1;
    b.correct += Number(r.is_correct);
    buckets.set(date, b);
  }
  const days: DayStat[] = [];
  for (let i = 0; i < WEEK_DAYS; i++) {
    const date = addDays(windowStart, i);
    const b = buckets.get(date) ?? { answered: 0, correct: 0 };
    days.push({
      date,
      answered: b.answered,
      correct: b.correct,
      correctRate: b.answered > 0 ? b.correct / b.answered : null,
    });
  }

  const weakSubjects = subjects
    .filter((s) => Number(s.answered) >= MIN_SUBJECT_ANSWERS)
    .map((s) => ({
      subject: s.subject,
      answered: Number(s.answered),
      correctRate: Number(s.correct) / Number(s.answered),
    }))
    .sort((a, b) => a.correctRate - b.correctRate || b.answered - a.answered || a.subject.localeCompare(b.subject))
    .slice(0, 3);

  const wrongByExam = wrong.map((w) => ({ examId: w.exam_id, name: w.name, count: Number(w.n) }));

  return {
    days,
    totalAnswered: Number(totalAnswered?.n ?? 0),
    totalQuestions: Number(totalQuestions?.n ?? 0),
    weakSubjects,
    wrongCount: wrongByExam.reduce((sum, w) => sum + w.count, 0),
    wrongByExam,
  };
}

/**
 * The last time the user practised in each study space (the latest attempt's start, as a Seoul date). Spaces without any
 * attempt are missing from the map.
 */
export async function lastActivityByExam(db: Db, userId: string): Promise<Map<number, string>> {
  const rows = await all<{ exam_id: number; started_at: string }>(
    db,
    `SELECT a.exam_id, MAX(a.started_at) AS started_at
       FROM attempts a JOIN exams e ON e.id = a.exam_id
      WHERE e.user_id = ?
      GROUP BY a.exam_id`,
    userId,
  );
  return new Map(rows.map((r) => [Number(r.exam_id), seoulDateOf(r.started_at)]));
}

/**
 * Distinct questions answered at least once, per study space of the user (spaces with no answers are missing from the
 * map). Used for goal and study-space progress.
 */
export async function answeredCountByExam(db: Db, userId: string): Promise<Map<number, number>> {
  const rows = await all<{ exam_id: number; n: number }>(
    db,
    `SELECT a.exam_id AS exam_id, COUNT(DISTINCT aa.question_id) AS n
       FROM attempt_answers aa
       JOIN attempts a ON a.id = aa.attempt_id
       JOIN exams e ON e.id = a.exam_id
      WHERE e.user_id = ?
      GROUP BY a.exam_id`,
    userId,
  );
  return new Map(rows.map((r) => [Number(r.exam_id), Number(r.n)]));
}
