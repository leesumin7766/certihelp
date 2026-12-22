import { NextResponse } from 'next/server';
import { ConflictError, createReport } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId, readBody } from '@/lib/http';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Signed-in user reports a shared question: body { reason, comment? }. 201 on success, 409 when the user already has an
 * open report on it, 404 when the question is not one they can see (or is personal).
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const questionId = parseId((await params).id);
  if (questionId === null) return apiError(404, '문제를 찾을 수 없습니다.');
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  try {
    const report = await createReport(await getDb(), auth.user.id, questionId, body.value);
    if (!report) return apiError(404, '문제를 찾을 수 없습니다.');
    return NextResponse.json({ report }, { status: 201 });
  } catch (err) {
    if (err instanceof ConflictError) return apiError(409, '이미 신고했습니다.');
    return apiError(400, err instanceof Error ? err.message : '신고를 접수하지 못했습니다.');
  }
}
