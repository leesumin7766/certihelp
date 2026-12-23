import { NextResponse } from 'next/server';
import { buildIcsCalendar, findPredictedSession, getSessionForCalendar, isPredictedKey, sessionEvents, todayInSeoul } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError } from '@/lib/http';

export const dynamic = 'force-dynamic';

/**
 * GET /api/calendar/session/<id>.ics, or /api/calendar/session/pred:<certId>:<year>:<round>:<stage>.ics for a predicted
 * round. Public, like the schedule itself. Four all-day events: 접수 시작, 접수 마감, 시험일, 발표일 (dates that are not
 * published are left out). A predicted round's events are marked [예상].
 */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const file = (await params).file;
  const m = /^([1-9]\d*|pred:\d+:\d{4}:\d+:(?:written|practical|single))\.ics$/.exec(file);
  if (!m) return apiError(404, '일정을 찾을 수 없습니다.');
  if (isPredictedKey(m[1])) {
    const predicted = await findPredictedSession(await getDb(), todayInSeoul(), m[1]);
    if (!predicted) return apiError(404, '일정을 찾을 수 없습니다.');
    return new NextResponse(
      buildIcsCalendar({ name: `${predicted.cert.name} ${predicted.year}년 ${predicted.round}회 (예상)`, events: sessionEvents(predicted) }),
      {
        headers: {
          'content-type': 'text/calendar; charset=utf-8',
          'content-disposition': `attachment; filename="certihelp-predicted-${predicted.year}-${predicted.round}.ics"`,
          'cache-control': 'public, max-age=300',
        },
      },
    );
  }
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
