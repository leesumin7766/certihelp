import { expect, test } from '@playwright/test';
import { seoulDay } from './dash-helpers';

// Signed in as the E2E user (default storage state). The feed itself is token-authenticated, not cookie-authenticated.
test.describe('TC-ICS-02 personal calendar feed', () => {
  test('the feed needs a valid token (401 without, 404 with a wrong one) and includes the goal exam date', async ({ page, request }) => {
    // A goal for SQLD with a custom target date.
    const target = seoulDay(120);
    const created = await page.request.post('/api/goals', {
      data: { certSlug: 'sqld', targetDate: target, createStudySpace: false },
    });
    expect([201, 400]).toContain(created.status());

    await page.goto('/settings');
    const url = await page.getByTestId('calendar-feed-url').textContent();
    expect(url).toContain('/api/calendar/me.ics?token=');
    const feed = url!.trim();

    expect((await request.get(feed.replace(/token=.*$/, ''))).status()).toBe(401);
    expect((await request.get(`${feed.replace(/token=.*$/, '')}token=wrong-token`)).status()).toBe(404);

    const ok = await request.get(feed);
    expect(ok.status()).toBe(200);
    expect(ok.headers()['content-type']).toContain('text/calendar');
    const ics = await ok.text();
    expect(ics).toContain(`DTSTART;VALUE=DATE:${target.replaceAll('-', '')}`);
    expect(ics).toContain('SQLD (SQL 개발자) 목표 시험');
  });
});
