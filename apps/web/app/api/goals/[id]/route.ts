import { NextResponse } from 'next/server';
import { deleteGoal, dismissGoalDateNotice, updateGoalStatus } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId, readBody } from '@/lib/http';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Body: { status: "planned" | "applied" | "passed" | "failed" } or { dismissNotice: true } (hides the date-change banner
 * of a goal whose predicted date became official). Owner only.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const id = parseId((await params).id);
  if (id === null) return apiError(404, '목표 시험을 찾을 수 없습니다.');
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  const input = (body.value ?? {}) as { status?: unknown; dismissNotice?: unknown };
  try {
    if (input.dismissNotice === true) {
      const dismissed = await dismissGoalDateNotice(await getDb(), auth.user.id, id);
      if (!dismissed) return apiError(404, '목표 시험을 찾을 수 없습니다.');
      return NextResponse.json({ goal: dismissed });
    }
    const goal = await updateGoalStatus(await getDb(), auth.user.id, id, input.status);
    if (!goal) return apiError(404, '목표 시험을 찾을 수 없습니다.');
    return NextResponse.json({ goal });
  } catch (err) {
    return apiError(400, err instanceof Error ? err.message : '상태를 바꾸지 못했습니다.');
  }
}

/** Removes the goal. The linked study space stays. Owner only. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const id = parseId((await params).id);
  if (id === null || !(await deleteGoal(await getDb(), auth.user.id, id))) {
    return apiError(404, '목표 시험을 찾을 수 없습니다.');
  }
  return NextResponse.json({ ok: true });
}
