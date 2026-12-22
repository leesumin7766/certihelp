import { expect, test } from '@playwright/test';
import { addSessionAsAdmin } from './dash-helpers';
import { E2E_ADMIN_STORAGE_STATE, E2E_BASE_URL } from './paths';

const CERT = '정보처리산업기사';
const CERT_SLUG = 'info-processing-industrial-engineer';

test.describe('TC-PRED-04 admin yearly draft', () => {
  test('copying last year creates hidden drafts; saving one with dates publishes it and its prediction disappears', async ({ page, browser }) => {
    await addSessionAsAdmin(
      browser,
      {
        certName: CERT,
        round: 62,
        regStart: '2026-01-05',
        regEnd: '2026-01-20',
        examStart: '2026-02-14',
        resultDate: '2026-03-06',
        sourceUrl: 'https://www.dataq.or.kr/e2e/pred-04',
      },
      '10.0.9.43',
    );

    const ctx = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: E2E_ADMIN_STORAGE_STATE,
      extraHTTPHeaders: { 'x-forwarded-for': '10.0.9.44' },
    });
    try {
      const admin = await ctx.newPage();
      await admin.goto('/admin?tab=schedules');
      admin.once('dialog', (d) => d.accept());
      await admin.locator('tr').filter({ hasText: CERT }).getByTestId('copy-year-button').click();
      await expect(admin.getByRole('status').filter({ hasText: '초안 1개를 만들었습니다' })).toBeVisible();
      const draft = admin.getByTestId('admin-session-row').filter({ hasText: '2027년 62회' });
      await expect(draft.getByTestId('draft-badge')).toHaveText('초안');

      // Users do not see the draft as an official round; the 2027 round is still only predicted.
      await page.goto(`/schedules?view=list&cert=${CERT_SLUG}`);
      await expect(page.locator('[data-testid="schedule-row"][data-predicted="false"]').filter({ hasText: '2027년 62회' })).toHaveCount(0);
      await expect(page.locator('[data-testid="schedule-row"][data-predicted="true"]').filter({ hasText: '2027년 62회' })).toHaveCount(1);

      // The admin checks the official announcement and saves the draft with its dates: it is published.
      await draft.getByRole('button', { name: '수정' }).click();
      const form = admin.getByRole('form', { name: '회차 정보' });
      await form.getByLabel('시험일 (필수)').fill('2027-02-20');
      await form.getByLabel(/출처 URL/).fill('https://www.dataq.or.kr/e2e/pred-04-2027');
      await form.getByRole('button', { name: '공식 공고 확인 후 저장' }).click();
      await expect(admin.getByRole('status').filter({ hasText: '일정을 저장했습니다' })).toBeVisible();
      await expect(admin.getByTestId('admin-session-row').filter({ hasText: '2027년 62회' }).getByTestId('draft-badge')).toHaveCount(0);

      await page.goto(`/schedules?view=list&cert=${CERT_SLUG}`);
      await expect(page.locator('[data-testid="schedule-row"][data-predicted="false"]').filter({ hasText: '2027년 62회' })).toContainText('2027.02.20');
      await expect(page.locator('[data-testid="schedule-row"][data-predicted="true"]').filter({ hasText: '2027년 62회' })).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });
});
