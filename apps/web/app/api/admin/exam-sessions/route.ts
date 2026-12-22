import { NextResponse } from 'next/server';
import { createExamSession, linkPredictedGoals, todayInSeoul } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, readBody } from '@/lib/http';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Admin: adds a session. Body: { certId, year, round, stage, regStart, regEnd, examStart, examEnd, resultDate, sourceUrl }. */
export async function POST(req: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const body = await readBody(req);
  if (!body.ok || typeof body.value !== 'object' || body.value === null) {
    return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  }
  const { certId, ...session } = body.value as { certId?: unknown };
  if (typeof certId !== 'number' || !Number.isInteger(certId)) return apiError(400, '자격증을 선택하세요.');
  try {
    const db = await getDb();
    const created = await createExamSession(db, certId, session, todayInSeoul());
    // A goal that waits for this predicted round is linked now, not on the next sync.
    await linkPredictedGoals(db);
    return NextResponse.json({ session: created }, { status: 201 });
  } catch (err) {
    return apiError(400, err instanceof Error ? err.message : '일정을 저장하지 못했습니다.');
  }
}
