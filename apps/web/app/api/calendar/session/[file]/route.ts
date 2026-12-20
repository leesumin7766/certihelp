import { NextResponse } from 'next/server';
import { buildIcsCalendar, getSessionForCalendar, sessionEvents } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError } from '@/lib/http';

export const dynamic = 'force-dynamic';

/**
 * GET /api/calendar/session/<id>.ics. Public, like the schedule itself. Four all-day events: 접수 시작, 접수 마감,
 * 시험일, 발표일 (dates that are not published are left out).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const m = /^([1-9]\d*)\.ics$/.exec((await params).file);
  if (!m) return apiError(404, '일정을 찾을 수 없습니다.');
  const session = await getSessionForCalendar(await getDb(), Number(m[1]));
  if (!session) return apiError(404, '일정을 찾을 수 없습니다.');
  const body = buildIcsCalendar({
    name: `${session.cert.name} ${session.year}년 ${session.round}회`,
    events: sessionEvents({ ...session, id: session.id }),
  });
  return new NextResponse(body, {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': `attachment; filename="certihelp-session-${session.id}.ics"`,
      'cache-control': 'public, max-age=300',
    },
  });
}
