import { NextResponse } from 'next/server';
import { createGoal, todayInSeoul } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, readBody } from '@/lib/http';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Body: { certSlug, sessionId? , targetDate?, createStudySpace? }. Creates a 목표 시험 for the signed-in user and, unless
 * createStudySpace is false, its linked study space. Answers 201 with { goal, examId }.
 */
export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  try {
    const result = await createGoal(await getDb(), auth.user.id, body.value, todayInSeoul());
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return apiError(400, err instanceof Error ? err.message : '목표 시험을 등록하지 못했습니다.');
  }
}
