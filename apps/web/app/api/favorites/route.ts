import { NextResponse } from 'next/server';
import { listFavoriteCertIds, mergeFavorites } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, readBody } from '@/lib/http';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** The signed-in user's favorite certification ids. */
export async function GET() {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  return NextResponse.json({ certIds: await listFavoriteCertIds(await getDb(), auth.user.id) });
}

/**
 * Body: { certIds: number[] }. Adds the favorites kept on this device before sign-in. Unknown ids are skipped.
 * Answers { added } with the number of new favorites.
 */
export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  const certIds = (body.value as { certIds?: unknown } | null)?.certIds;
  const added = await mergeFavorites(await getDb(), auth.user.id, certIds);
  return NextResponse.json({ added });
}
