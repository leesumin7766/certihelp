import { NextResponse } from 'next/server';
import { startPracticalGoal, todayInSeoul } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId, readBody } from '@/lib/http';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * 필기 → 실기 전환. Body (optional): { targetDate } for a passed written goal when no practical round is known yet.
 * Answers 201 when the practical goal was created, 200 with { status: 'existing' } when it already exists, and 200 with
 * { status: 'needs-date' } when the user must pick a date. Owner only.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const id = parseId((await params).id);
  if (id === null) return apiError(404, '목표 시험을 찾을 수 없습니다.');
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  const targetDate =
    typeof (body.value as { targetDate?: unknown } | null)?.targetDate === 'string'
      ? (body.value as { targetDate: string }).targetDate
      : null;
  if (targetDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return apiError(400, '날짜 형식이 올바르지 않습니다.');
  try {
    const result = await startPracticalGoal(await getDb(), auth.user.id, id, todayInSeoul(), { targetDate });
    if (!result) return apiError(404, '목표 시험을 찾을 수 없습니다.');
    return NextResponse.json(result, { status: result.status === 'created' ? 201 : 200 });
  } catch (err) {
    return apiError(400, err instanceof Error ? err.message : '실기 준비를 시작하지 못했습니다.');
  }
}
