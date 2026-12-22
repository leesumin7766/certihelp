import { expect, test } from '@playwright/test';
import { addSessionAsAdmin } from './dash-helpers';

// A predicted goal in the personal feed, and a predicted round's own calendar file. 데이터분석 준전문가 (ADsP) 77회 is
// seeded for 2026 here, so its 2027 round is predicted. Signed in as the E2E user.
const CERT = 'ADsP (데이터분석 준전문가)';

test.describe('TC-PRED-05 calendar feed with predicted rounds', () => {
  test('the personal feed marks a goal on a predicted round as [예상]; the round has its own calendar file', async ({ page, browser, request }) => {
    await addSessionAsAdmin(
      browser,
      {
        certName: CERT,
        round: 77,
        regStart: '2026-01-05',
        regEnd: '2026-01-20',
        examStart: '2026-02-14',
        resultDate: '2026-03-06',
        sourceUrl: 'https://www.dataq.or.kr/e2e/pred-05',
      },
      '10.0.9.45',
    );

    await page.goto('/certs/adsp');
    await page.getByLabel(/2027년 77회 · 예상 시험일/).check();
    await page.getByRole('button', { name: '목표 시험 등록하기' }).click();
    await expect(page.getByRole('status').filter({ hasText: '목표 시험이 등록되었습니다' })).toBeVisible();

    // The predicted round's own calendar file (from its timeline item).
    await page.goto('/certs/adsp');
    const item = page.getByTestId('session-timeline-item').filter({ hasText: '2027년 77회' });
    const href = await item.locator('a[href*="/api/calendar/session/"]').first().getAttribute('href');
    expect(href).toMatch(/^\/api\/calendar\/session\/pred:\d+:2027:77:single\.ics$/);
    const single = await request.get(href!);
    expect(single.status()).toBe(200);
    expect(single.headers()['content-disposition']).toContain('attachment');
    const singleIcs = (await single.text()).replace(/\r\n /g, '');
    expect(singleIcs).toContain('SUMMARY:[예상] ');
    expect(singleIcs).toContain('작년 일정을 기준으로 한 예상입니다');

    // The personal feed: the goal's event carries the prefix and the note.
    await page.goto('/settings');
    const url = (await page.getByTestId('calendar-feed-url').textContent())!.trim();
    const feed = await request.get(url);
    expect(feed.status()).toBe(200);
    const ics = (await feed.text()).replace(/\r\n /g, '');
    expect(ics).toContain('SUMMARY:[예상] ADsP (데이터분석 준전문가) 목표 시험');
    expect(ics).toContain('DESCRIPTION:작년 일정을 기준으로 한 예상입니다. 공식 공고를 확인하세요.');
  });
});
