import { NextResponse } from 'next/server';
import { deleteExamSession, linkPredictedGoals, updateExamSession, todayInSeoul } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId, readBody } from '@/lib/http';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Admin: updates a session. The body is the full session (checked_at becomes today; saving also publishes a draft). */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const id = parseId((await params).id);
  if (id === null) return apiError(404, '일정을 찾을 수 없습니다.');
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  try {
    const db = await getDb();
    const session = await updateExamSession(db, id, body.value, todayInSeoul());
    if (!session) return apiError(404, '일정을 찾을 수 없습니다.');
    await linkPredictedGoals(db);
    return NextResponse.json({ session });
  } catch (err) {
    return apiError(400, err instanceof Error ? err.message : '일정을 저장하지 못했습니다.');
  }
}

/** Admin: deletes a session. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const id = parseId((await params).id);
  if (id === null || !(await deleteExamSession(await getDb(), id))) return apiError(404, '일정을 찾을 수 없습니다.');
  return NextResponse.json({ ok: true });
}
