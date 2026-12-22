import { NextResponse } from 'next/server';
import { copyYearAsDrafts, linkPredictedGoals } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, readBody } from '@/lib/http';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Admin: "작년 회차로 {year}년 초안 만들기". Body: { certId, year }. Creates drafts for `year` from the stored rounds of
 * year-1 (dates moved one year on). Existing rounds are skipped, never overwritten. Drafts stay hidden from users until an
 * admin saves each one with the official dates. Answers 201 with { created, skipped, sessions }.
 */
export async function POST(req: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const body = await readBody(req);
  if (!body.ok || typeof body.value !== 'object' || body.value === null) {
    return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  }
  const { certId, year } = body.value as { certId?: unknown; year?: unknown };
  if (typeof certId !== 'number' || !Number.isInteger(certId)) return apiError(400, '자격증을 선택하세요.');
  if (typeof year !== 'number' || !Number.isInteger(year)) return apiError(400, '연도를 입력하세요.');
  try {
    const db = await getDb();
    const result = await copyYearAsDrafts(db, certId, year);
    await linkPredictedGoals(db);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return apiError(400, err instanceof Error ? err.message : '초안을 만들지 못했습니다.');
  }
}
