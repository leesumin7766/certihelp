import { NextResponse } from 'next/server';
import { addFavorite, removeFavorite } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId } from '@/lib/http';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Marks a certification as a 관심 자격증 for the signed-in user. Marking it twice is fine. */
export async function POST(_req: Request, { params }: { params: Promise<{ certId: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const certId = parseId((await params).certId);
  if (certId === null) return apiError(404, '자격증을 찾을 수 없습니다.');
  try {
    await addFavorite(await getDb(), auth.user.id, certId);
    return NextResponse.json({ ok: true, certId, favorite: true });
  } catch {
    return apiError(404, '자격증을 찾을 수 없습니다.');
  }
}

/** Removes the certification from the user's favorites. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ certId: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const certId = parseId((await params).certId);
  if (certId === null) return apiError(404, '자격증을 찾을 수 없습니다.');
  await removeFavorite(await getDb(), auth.user.id, certId);
  return NextResponse.json({ ok: true, certId, favorite: false });
}
