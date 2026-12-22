import { NextResponse } from 'next/server';
import { deleteSharedQuestion, updateSharedQuestion } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId, readBody } from '@/lib/http';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Admin: replaces the content of a shared question (the whole question, validated like an import). Status is kept. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const id = parseId((await params).id);
  if (id === null) return apiError(404, '문제를 찾을 수 없습니다.');
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  try {
    const question = await updateSharedQuestion(await getDb(), admin.user.id, id, body.value);
    if (!question) return apiError(404, '공용 문제를 찾을 수 없습니다.');
    return NextResponse.json({ question });
  } catch (err) {
    return apiError(400, err instanceof Error ? err.message : '문제를 수정하지 못했습니다.');
  }
}

/** Admin: deletes a shared question nobody has attempted; an attempted one is hidden instead (history stays). */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const id = parseId((await params).id);
  if (id === null) return apiError(404, '문제를 찾을 수 없습니다.');
  const result = await deleteSharedQuestion(await getDb(), admin.user.id, id);
  if (result === 'not-found') return apiError(404, '공용 문제를 찾을 수 없습니다.');
  return NextResponse.json({ result });
}
