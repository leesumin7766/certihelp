import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { runQnetSync } from '@/lib/qnet-sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Same-length constant-time comparison of the bearer token with CRON_SECRET. Unset secret: always false. */
function authorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Daily official schedule sync (Vercel Cron, vercel.json: 03:00 KST). Vercel sends `Authorization: Bearer ${CRON_SECRET}`.
 * 200 with the summary when the run succeeded, 502 with the summary (and error) when it did not.
 */
export async function GET(req: Request) {
  if (!authorized(req.headers.get('authorization'), process.env.CRON_SECRET?.trim())) {
    return NextResponse.json({ error: '인증되지 않은 요청입니다.' }, { status: 401 });
  }
  const summary = await runQnetSync();
  return NextResponse.json(summary, { status: summary.ok ? 200 : 502 });
}
