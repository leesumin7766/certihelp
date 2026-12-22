import { NextResponse } from 'next/server';
import { resolveReport } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId } from '@/lib/http';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Admin: marks a report resolved. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const id = parseId((await params).id);
  if (id === null) return apiError(404, '신고를 찾을 수 없습니다.');
  const result = await resolveReport(await getDb(), admin.user.id, id);
  if (result === 'not-found') return apiError(404, '신고를 찾을 수 없습니다.');
  if (result === 'already-resolved') return apiError(409, '이미 해결된 신고입니다.');
  return NextResponse.json({ resolved: true });
}
