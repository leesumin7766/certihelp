import { NextResponse } from 'next/server';
import { finishAttempt, getAttempt } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId } from '@/lib/http';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const userId = auth.user.id;
  const attemptId = parseId((await params).id);
  const db = await getDb();
  const attempt = attemptId === null ? null : await getAttempt(db, userId, attemptId);
  if (!attempt || attemptId === null) return apiError(404, '응시 기록을 찾을 수 없습니다.');
  // A stale tab must not score an attempt that was already submitted or abandoned.
  if (attempt.finishedAt) return apiError(409, '이미 제출되었거나 중단된 응시입니다.');
  const done = await finishAttempt(db, userId, attemptId);
  return NextResponse.json({ attemptId: done.id, score: done.score, correct: done.correct, total: done.total });
}
