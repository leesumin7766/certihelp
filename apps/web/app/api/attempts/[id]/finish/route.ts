import { NextResponse } from 'next/server';
import { finishAttempt, getAttempt } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const attemptId = parseId((await params).id);
  const db = getDb();
  if (attemptId === null || !getAttempt(db, attemptId)) return apiError(404, '응시 기록을 찾을 수 없습니다.');
  const done = finishAttempt(db, attemptId);
  return NextResponse.json({ attemptId: done.id, score: done.score, correct: done.correct, total: done.total });
}
