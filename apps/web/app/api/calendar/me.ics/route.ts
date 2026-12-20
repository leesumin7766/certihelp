import { NextResponse } from 'next/server';
import { buildIcsCalendar, findUserIdByCalendarToken, listCalendarFeedEvents, todayInSeoul } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError } from '@/lib/http';

export const dynamic = 'force-dynamic';

/**
 * GET /api/calendar/me.ics?token=… The personal feed: goals and the favorite certifications' dates. The token is the
 * only credential (no cookie), so the address can be subscribed to from any calendar app. Missing token: 401. Unknown
 * or regenerated token: 404.
 */
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!token) return apiError(401, '구독 주소에 토큰이 없습니다.');
  const db = await getDb();
  const userId = await findUserIdByCalendarToken(db, token);
  if (!userId) return apiError(404, '구독 주소를 찾을 수 없습니다. 설정에서 주소를 다시 복사하세요.');
  const events = await listCalendarFeedEvents(db, userId, todayInSeoul());
  return new NextResponse(buildIcsCalendar({ name: 'CertiHelp 내 일정', events }), {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'cache-control': 'private, no-store',
    },
  });
}
