import { expect, test } from '@playwright/test';
import { addSessionAsAdmin } from './dash-helpers';

// Serial chain: TC-PRED-01 seeds the 2026 round that this spec builds on, so run the TC-PRED files together.
const CERT = '정보처리기사';

test.describe('TC-PRED-02 goal on a predicted round, linked when the official round is published', () => {
  test('the goal shows 예상 D-n; when the admin publishes a different date, a banner shows both dates until dismissed', async ({ page, browser }) => {
    await page.goto('/certs/info-processing-engineer');
    await page.getByLabel(/2027년 61회 · 예상 시험일 2027\.02\.13/).check();
    await page.getByRole('button', { name: '목표 시험 등록하기' }).click();
    await expect(page.getByRole('status').filter({ hasText: '목표 시험이 등록되었습니다' })).toBeVisible();

    // The E2E user has other goals from earlier specs, so this goal is found by its predicted target date.
    await page.goto('/');
    const goal = page.getByTestId('goal-card').filter({ hasText: '예상 목표일 2027.02.13' });
    await expect(goal).toHaveCount(1);
    await expect(goal.getByTestId('goal-dday')).toHaveText(/^예상 D-\d+$/);
    await expect(goal).toContainText('공식 일정이 나오면 자동으로 맞춰 드려요');
    await expect(goal.getByTestId('goal-date-notice')).toHaveCount(0);

    // The admin publishes the official 2027 round with another exam date (2027-02-20).
    await addSessionAsAdmin(
      browser,
      {
        certName: CERT,
        year: 2027,
        round: 61,
        examStart: '2027-02-20',
        sourceUrl: 'https://www.dataq.or.kr/e2e/pred-02',
      },
      '10.0.9.42',
    );

    await page.goto('/');
    const linked = page.getByTestId('goal-card').filter({ has: page.getByTestId('goal-date-notice') });
    await expect(linked).toHaveCount(1);
    const notice = linked.getByTestId('goal-date-notice');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('2027.02.13');
    await expect(notice).toContainText('2027.02.20');
    await expect(linked).toContainText(CERT);
    await expect(linked.getByTestId('goal-dday')).toHaveText(/^D-\d+$/);
    await expect(linked).not.toContainText('공식 일정이 나오면 자동으로 맞춰 드려요');

    await notice.getByRole('button', { name: '확인' }).click();
    await expect(page.getByTestId('goal-date-notice')).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('goal-date-notice')).toHaveCount(0);
  });
});
