import { expect, test } from '@playwright/test';
import { addSessionAsAdmin, seoulDay, sessionCard } from './dash-helpers';

test.describe('TC-DASH-02 admin adds an open session', () => {
  test.use({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-forwarded-for': '10.0.8.2' } });

  test('an admin adds an SQLD session that is open now; it shows under 지금 접수 중 with D-n and the source link', async ({ page, browser }) => {
    const sourceUrl = `https://www.dataq.or.kr/e2e/dash-02-${Date.now()}`;
    await addSessionAsAdmin(
      browser,
      {
        certName: 'SQLD (SQL 개발자)',
        round: 81,
        regStart: seoulDay(-2),
        regEnd: seoulDay(7),
        examStart: seoulDay(30),
        examEnd: seoulDay(30),
        resultDate: seoulDay(45),
        sourceUrl,
      },
      '10.0.8.20',
    );

    // Public check, signed out (this context has no session).
    await page.goto('/');
    const card = sessionCard(page, sourceUrl);
    await expect(card).toBeVisible();
    await expect(card.getByRole('heading', { name: 'SQLD (SQL 개발자)' })).toBeVisible();
    await expect(card).toContainText(`${seoulDay(0).slice(0, 4)}년 81회`);
    await expect(card.getByTestId('reg-status')).toHaveText('접수 중');
    await expect(card).toContainText('D-7 마감');
    await expect(card).toContainText('D-30');
    await expect(card.getByRole('link', { name: '접수 공고 보기' })).toHaveAttribute('href', sourceUrl);
    await expect(card).toContainText('최종 확인');
  });
});
