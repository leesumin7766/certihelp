import { NextResponse } from 'next/server';
import { deleteSummary } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId } from '@/lib/http';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Deletes a summary the user owns. Other users' summaries are 404. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const summaryId = parseId((await params).id);
  if (summaryId === null || !(await deleteSummary(await getDb(), auth.user.id, summaryId))) {
    return apiError(404, '요약본을 찾을 수 없습니다.');
  }
  return NextResponse.json({ deleted: true });
}
