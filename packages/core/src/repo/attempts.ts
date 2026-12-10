import type { Db } from '../db';
import {
  type Attempt,
  type AttemptAnswer,
  type AttemptMode,
  ATTEMPT_MODES,
  type Question,
  type WrongAnswer,
  type SubjectStat,
} from '../schema';
import { all, assertExam, get, nowIso, tx } from './util';
import { getQuestion, type QuestionRow, toQuestion } from './questions';

interface AttemptRow {
  id: number;
  exam_id: number;
  mode: string;
  started_at: string;
  finished_at: string | null;
  score: number | null;
  correct: number | null;
  total: number | null;
  abandoned: number;
}

function toAttempt(r: AttemptRow): Attempt {
  return {
    id: r.id,
    examId: r.exam_id,
    mode: r.mode as AttemptMode,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    score: r.score,
    correct: r.correct,
    total: r.total,
    abandoned: r.abandoned === 1,
  };
}

function normalizeText(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** multiple_choice: Number(selected) === answer. short_answer: normalized string equality. */
export function gradeAnswer(question: Question, selected: string | number | null): boolean {
  if (selected === null) return false;
  if (question.type === 'multiple_choice') {
    if (typeof selected === 'string' && selected.trim() === '') return false;
    return Number(selected) === Number(question.answer);
  }
  return normalizeText(String(selected)) === normalizeText(String(question.answer));
}

export function startAttempt(db: Db, examId: number, mode: AttemptMode, questionIds: number[]): Attempt {
  assertExam(db, examId);
  if (!(ATTEMPT_MODES as readonly string[]).includes(mode)) throw new Error(`invalid mode: ${mode}`);
  const ids = [...new Set(questionIds)];
  if (ids.length === 0) throw new Error('questionIds must not be empty');

  return tx(db, () => {
    for (const id of ids) {
      const q = get<{ id: number }>(db, 'SELECT id FROM questions WHERE id = ? AND exam_id = ?', id, examId);
      if (!q) throw new Error(`question not found in exam ${examId}: ${id}`);
    }
    const res = db
      .prepare('INSERT INTO attempts (exam_id, mode, started_at, total) VALUES (?, ?, ?, ?)')
      .run(examId, mode, nowIso(), ids.length);
    const attemptId = Number(res.lastInsertRowid);
    const ins = db.prepare('INSERT INTO attempt_questions (attempt_id, question_id, position) VALUES (?, ?, ?)');
    ids.forEach((qid, pos) => ins.run(attemptId, qid, pos));
    return getAttemptRow(db, attemptId)!;
  });
}

function getAttemptRow(db: Db, id: number): Attempt | null {
  const r = get<AttemptRow>(db, 'SELECT * FROM attempts WHERE id = ?', id);
  return r ? toAttempt(r) : null;
}

/** The newest unfinished attempt of this mode for the exam (the one a user can resume), or null. */
export function getActiveAttempt(db: Db, examId: number, mode: AttemptMode): Attempt | null {
  const r = get<AttemptRow>(
    db,
    `SELECT * FROM attempts
      WHERE exam_id = ? AND mode = ? AND finished_at IS NULL AND abandoned = 0
      ORDER BY id DESC LIMIT 1`,
    examId,
    mode,
  );
  return r ? toAttempt(r) : null;
}

/**
 * Ends an unfinished attempt without scoring it ("새로 시작").
 * The attempt is hidden from listAttempts (dashboard). Its recorded answers are NOT removed:
 * they were real answers, so they keep counting in getSubjectStats and getWrongAnswers.
 */
export function abandonAttempt(db: Db, attemptId: number): Attempt {
  const attempt = getAttemptRow(db, attemptId);
  if (!attempt) throw new Error(`attempt not found: ${attemptId}`);
  if (attempt.finishedAt) throw new Error(`attempt already finished: ${attemptId}`);
  db.prepare('UPDATE attempts SET finished_at = ?, abandoned = 1 WHERE id = ? AND finished_at IS NULL').run(
    nowIso(),
    attemptId,
  );
  return getAttemptRow(db, attemptId)!;
}

export function recordAnswer(
  db: Db,
  attemptId: number,
  questionId: number,
  selected: string | number | null,
): { isCorrect: boolean; question: Question } {
  const attempt = getAttemptRow(db, attemptId);
  if (!attempt) throw new Error(`attempt not found: ${attemptId}`);
  const member = get(
    db,
    'SELECT 1 AS x FROM attempt_questions WHERE attempt_id = ? AND question_id = ?',
    attemptId,
    questionId,
  );
  if (!member) throw new Error(`question ${questionId} is not part of attempt ${attemptId}`);
  const question = getQuestion(db, questionId)!;
  const isCorrect = gradeAnswer(question, selected);

  tx(db, () => {
    const { s } = get<{ s: number }>(db, 'SELECT COALESCE(MAX(seq), 0) + 1 AS s FROM attempt_answers')!;
    db.prepare(
      `INSERT INTO attempt_answers (attempt_id, question_id, selected, is_correct, answered_at, seq)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (attempt_id, question_id) DO UPDATE SET
         selected = excluded.selected,
         is_correct = excluded.is_correct,
         answered_at = excluded.answered_at,
         seq = excluded.seq`,
    ).run(attemptId, questionId, JSON.stringify(selected ?? null), isCorrect ? 1 : 0, nowIso(), s);
  });

  return { isCorrect, question };
}

export function finishAttempt(db: Db, attemptId: number): Attempt {
  if (!getAttemptRow(db, attemptId)) throw new Error(`attempt not found: ${attemptId}`);
  return tx(db, () => {
    const total = get<{ c: number }>(
      db,
      'SELECT COUNT(*) AS c FROM attempt_questions WHERE attempt_id = ?',
      attemptId,
    )!.c;
    const correct = get<{ c: number }>(
      db,
      'SELECT COUNT(*) AS c FROM attempt_answers WHERE attempt_id = ? AND is_correct = 1',
      attemptId,
    )!.c;
    const score = total === 0 ? 0 : Math.round((100 * correct) / total);
    db.prepare('UPDATE attempts SET finished_at = ?, correct = ?, total = ?, score = ? WHERE id = ?').run(
      nowIso(),
      correct,
      total,
      score,
      attemptId,
    );
    return getAttemptRow(db, attemptId)!;
  });
}

export function getAttempt(
  db: Db,
  id: number,
): (Attempt & { answers: (AttemptAnswer & { question: Question })[] }) | null {
  const attempt = getAttemptRow(db, id);
  if (!attempt) return null;
  const rows = all<{ question_id: number; selected: string | null; is_correct: number; answered_at: string }>(
    db,
    `SELECT aa.question_id, aa.selected, aa.is_correct, aa.answered_at
       FROM attempt_answers aa
       JOIN attempt_questions aq ON aq.attempt_id = aa.attempt_id AND aq.question_id = aa.question_id
      WHERE aa.attempt_id = ?
      ORDER BY aq.position`,
    id,
  );
  const answers = rows.map((r) => ({
    attemptId: id,
    questionId: r.question_id,
    selected: JSON.parse(r.selected ?? 'null') as string | number | null,
    isCorrect: r.is_correct === 1,
    answeredAt: r.answered_at,
    question: getQuestion(db, r.question_id)!,
  }));
  return { ...attempt, answers };
}

/** Every question assigned to the attempt, in attempt order, including unanswered ones. */
export function getAttemptQuestions(db: Db, attemptId: number): Question[] {
  return all<QuestionRow>(
    db,
    `SELECT q.* FROM attempt_questions aq
       JOIN questions q ON q.id = aq.question_id
      WHERE aq.attempt_id = ?
      ORDER BY aq.position`,
    attemptId,
  ).map(toQuestion);
}

/** Recent attempts for the dashboard. Abandoned attempts are hidden (see abandonAttempt). */
export function listAttempts(db: Db, examId: number, limit = 10): Attempt[] {
  return all<AttemptRow>(
    db,
    'SELECT * FROM attempts WHERE exam_id = ? AND abandoned = 0 ORDER BY id DESC LIMIT ?',
    examId,
    limit,
  ).map(toAttempt);
}

export function getSubjectStats(db: Db, examId: number): SubjectStat[] {
  return all<{ subject: string; question_count: number; answered_count: number; correct_rate: number | null }>(
    db,
    `SELECT q.subject AS subject,
            COUNT(*) AS question_count,
            (SELECT COUNT(DISTINCT aa.question_id)
               FROM attempt_answers aa JOIN questions x ON x.id = aa.question_id
              WHERE x.exam_id = q.exam_id AND x.subject = q.subject) AS answered_count,
            (SELECT AVG(aa.is_correct)
               FROM attempt_answers aa JOIN questions x ON x.id = aa.question_id
              WHERE x.exam_id = q.exam_id AND x.subject = q.subject) AS correct_rate
       FROM questions q
      WHERE q.exam_id = ?
      GROUP BY q.subject
      ORDER BY q.subject`,
    examId,
  ).map((r) => ({
    subject: r.subject,
    questionCount: r.question_count,
    answeredCount: r.answered_count,
    correctRate: r.correct_rate,
  }));
}

/** Questions whose most recent recorded answer (across all attempts) is wrong. */
export function getWrongAnswers(db: Db, examId: number, limit = 50): WrongAnswer[] {
  const rows = all<{ question_id: number; selected: string | null; answered_at: string }>(
    db,
    `SELECT aa.question_id, aa.selected, aa.answered_at
       FROM attempt_answers aa
       JOIN questions q ON q.id = aa.question_id
      WHERE q.exam_id = ?
        AND aa.is_correct = 0
        AND aa.seq = (SELECT MAX(x.seq) FROM attempt_answers x WHERE x.question_id = aa.question_id)
      ORDER BY aa.seq DESC
      LIMIT ?`,
    examId,
    limit,
  );
  return rows.map((r) => ({
    question: getQuestion(db, r.question_id)!,
    lastSelected: JSON.parse(r.selected ?? 'null') as string | number | null,
    answeredAt: r.answered_at,
  }));
}
