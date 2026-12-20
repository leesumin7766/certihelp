import { expect, test } from '@playwright/test';
import { addSessionAsAdmin, seoulDay } from './dash-helpers';

// Public page: no session needed. Sessions are added by the admin first (each with its own round number).
test.use({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-forwarded-for': '10.0.8.5' } });

test.describe('TC-DASH-05 schedule filters', () => {
  test('the 접수 상태 and 자격증 filters narrow the list; the table has the agreed columns', async ({ page, browser }) => {
    const adspUrl = `https://www.dataq.or.kr/e2e/dash-05-adsp-${Date.now()}`;
    const sqldUrl = `https://www.dataq.or.kr/e2e/dash-05-sqld-${Date.now()}`;
    await addSessionAsAdmin(
      browser,
      {
        certName: 'ADsP (데이터분석 준전문가)',
        round: 84,
        regStart: seoulDay(5),
        regEnd: seoulDay(20),
        examStart: seoulDay(60),
        examEnd: seoulDay(60),
        resultDate: seoulDay(75),
        sourceUrl: adspUrl,
      },
      '10.0.8.50',
    );
    await addSessionAsAdmin(
      browser,
      {
        certName: 'SQLD (SQL 개발자)',
        round: 85,
        regStart: seoulDay(-3),
        regEnd: seoulDay(8),
        examStart: seoulDay(40),
        examEnd: seoulDay(40),
        resultDate: seoulDay(55),
        sourceUrl: sqldUrl,
      },
      '10.0.8.51',
    );

    await page.goto('/schedules');
    await expect(page.getByTestId('schedule-table')).toBeVisible();
    // Columns of the agreed table.
    for (const head of ['자격증', '회차', '접수 상태', '접수 기간', '시험일', '발표일', '출처']) {
      await expect(page.getByTestId('schedule-table').getByRole('columnheader', { name: head, exact: true })).toBeVisible();
    }

    // 접수 상태 = 접수 중: the SQLD session is there, the upcoming ADsP session is not.
    await page.getByLabel('접수 상태').selectOption('open');
    await page.getByRole('button', { name: '필터 적용' }).click();
    await expect(page).toHaveURL(/status=open/);
    await expect(page.locator(`a[href="${sqldUrl}"]`).first()).toBeVisible();
    await expect(page.locator(`a[href="${adspUrl}"]`)).toHaveCount(0);
    const statuses = page.getByTestId('schedule-table').getByTestId('reg-status');
    await expect(statuses.first()).toHaveText('접수 중');
    for (const s of await statuses.all()) await expect(s).toHaveText('접수 중');

    // 자격증 = ADsP and 접수 상태 = 접수 예정: exactly the ADsP session.
    await page.getByLabel('접수 상태').selectOption('upcoming');
    await page.getByLabel('자격증').selectOption({ label: 'ADsP (데이터분석 준전문가)' });
    await page.getByRole('button', { name: '필터 적용' }).click();
    await expect(page).toHaveURL(/status=upcoming/);
    await expect(page).toHaveURL(/cert=adsp/);
    await expect(page.locator(`a[href="${adspUrl}"]`).first()).toBeVisible();
    const rows = page.getByTestId('schedule-table').getByTestId('schedule-row');
    await expect(rows.filter({ hasNotText: 'ADsP' })).toHaveCount(0);
    await expect(page.getByTestId('schedule-count')).toContainText('건');

    // 초기화 returns to the full list.
    await page.getByRole('link', { name: '초기화' }).click();
    await expect(page).toHaveURL(/\/schedules$/);
    await expect(page.locator(`a[href="${sqldUrl}"]`).first()).toBeVisible();
    await expect(page.locator(`a[href="${adspUrl}"]`).first()).toBeVisible();
  });
});
