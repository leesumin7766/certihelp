import { NextResponse } from 'next/server';
import { rotateCalendarToken } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Creates a new feed token for the signed-in user. The previous address stops working. */
export async function POST() {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const token = await rotateCalendarToken(await getDb(), auth.user.id);
  return NextResponse.json({ token });
}
