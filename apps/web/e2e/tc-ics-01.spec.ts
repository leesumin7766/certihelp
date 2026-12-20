import { expect, test } from '@playwright/test';
import { addSessionAsAdmin, seoulDay } from './dash-helpers';

test.describe('TC-ICS-01 session calendar file', () => {
  test('a session .ics downloads with four all-day VEVENTs on the right dates', async ({ page, browser, request }) => {
    const sourceUrl = `https://www.dataq.or.kr/e2e/ics-01-${Date.now()}`;
    const regStart = seoulDay(60);
    const regEnd = seoulDay(70);
    const examStart = seoulDay(80);
    const resultDate = seoulDay(95);
    await addSessionAsAdmin(
      browser,
      { certName: 'SQLD (SQL 개발자)', round: 87, regStart, regEnd, examStart, examEnd: examStart, resultDate, sourceUrl },
      '10.0.9.30',
    );

    // The timeline on the certification page has the calendar link of each upcoming session.
    await page.goto('/certs/sqld');
    const item = page.getByTestId('session-timeline-item').filter({ hasText: `${seoulDay(0).slice(0, 4)}년 87회` });
    const href = await item.locator('a[href$=".ics"]').getAttribute('href');
    expect(href).toMatch(/^\/api\/calendar\/session\/\d+\.ics$/);

    const res = await request.get(href!);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/calendar');
    expect(res.headers()['content-disposition']).toContain('attachment');
    const ics = await res.text();
    expect(ics.startsWith('BEGIN:VCALENDAR')).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)?.length).toBe(4);
    const dates = [...ics.matchAll(/DTSTART;VALUE=DATE:(\d{8})/g)].map((m) => m[1]);
    expect(dates).toEqual([regStart, regEnd, examStart, resultDate].map((d) => d.replaceAll('-', '')));
    expect(ics).toContain('X-WR-TIMEZONE:Asia/Seoul');
    expect(ics).toMatch(/UID:session-\d+-exam@certihelp/);
  });
});
