import { NextResponse } from 'next/server';
import { getAttempt, getAttemptQuestions, getExam } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { toPublic, toRecorded } from '@/lib/attempt-view';
import { apiError, parseId } from '@/lib/http';
import type { AttemptDetailResult } from '@/lib/types';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Restores an unfinished attempt so the client can continue it. Same shape as the start response,
 * plus the answers already recorded. Answers are only revealed where the mode already reveals them.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const userId = auth.user.id;
  const attemptId = parseId((await params).id);
  const db = await getDb();
  const attempt = attemptId === null ? null : await getAttempt(db, userId, attemptId);
  if (!attempt || attemptId === null) return apiError(404, '응시 기록을 찾을 수 없습니다.');
  if (attempt.finishedAt) return apiError(409, '이미 제출되었거나 중단된 응시입니다. 이어서 풀 수 없습니다.');
  const exam = await getExam(db, userId, attempt.examId);
  if (!exam) return apiError(404, '시험을 찾을 수 없습니다.');

  const body: AttemptDetailResult = {
    attemptId: attempt.id,
    mode: attempt.mode,
    startedAt: attempt.startedAt,
    exam: { name: exam.name, timeLimitMin: attempt.timeLimitMin ?? exam.timeLimitMin },
    questions: (await getAttemptQuestions(db, userId, attemptId)).map(toPublic),
    answers: toRecorded(attempt.mode, attempt.answers),
  };
  return NextResponse.json(body);
}
