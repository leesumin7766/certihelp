import { NextResponse } from 'next/server';
import { deleteQuestion, PermissionError, updateQuestion } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId, readBody } from '@/lib/http';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Replaces a question the user owns. The body is the whole question, validated like an import. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const questionId = parseId((await params).id);
  if (questionId === null) return apiError(404, '문제를 찾을 수 없습니다.');
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  try {
    const question = await updateQuestion(await getDb(), auth.user.id, questionId, body.value);
    if (!question) return apiError(404, '문제를 찾을 수 없습니다.');
    return NextResponse.json({ question });
  } catch (err) {
    if (err instanceof PermissionError) return apiError(403, err.message);
    return apiError(400, err instanceof Error ? err.message : '문제를 수정하지 못했습니다.');
  }
}

/** Deletes a question the user owns. Past attempts keep their stored scores. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const questionId = parseId((await params).id);
  if (questionId === null) return apiError(404, '문제를 찾을 수 없습니다.');
  try {
    if (!(await deleteQuestion(await getDb(), auth.user.id, questionId))) return apiError(404, '문제를 찾을 수 없습니다.');
  } catch (err) {
    if (err instanceof PermissionError) return apiError(403, err.message);
    throw err;
  }
  return NextResponse.json({ deleted: true });
}
