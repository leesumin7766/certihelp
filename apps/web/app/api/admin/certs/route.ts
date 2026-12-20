import { NextResponse } from 'next/server';
import { upsertCertification } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, readBody } from '@/lib/http';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Admin: creates a certification, or updates the one with the same slug (the body is the full record). */
export async function POST(req: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  try {
    const certification = await upsertCertification(await getDb(), body.value);
    return NextResponse.json({ certification });
  } catch (err) {
    return apiError(400, err instanceof Error ? err.message : '자격증을 저장하지 못했습니다.');
  }
}
