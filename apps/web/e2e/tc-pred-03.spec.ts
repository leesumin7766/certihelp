import { expect, test } from '@playwright/test';

test.describe('TC-PRED-03 past rounds', () => {
  test('지난 일정 is off by default and lists ended rounds, newest first, when on; the certification page has a collapsible list', async ({ page }) => {
    await page.goto('/schedules?view=list&cert=info-processing-engineer');
    await expect(page.getByTestId('past-section')).toHaveCount(0);

    await page.goto('/schedules?view=list&cert=info-processing-engineer&past=1');
    const section = page.getByTestId('past-section');
    await expect(section).toBeVisible();
    await expect(section).toContainText('2026년 61회');
    await expect(page.getByTestId('chip-past')).toHaveAttribute('aria-pressed', 'true');
    // The upcoming list does not repeat ended rounds.
    await expect(page.locator('[data-testid="schedule-table"] [data-testid="schedule-row"]').filter({ hasText: '2026년 61회' })).toHaveCount(0);

    await page.goto('/certs/info-processing-engineer');
    const past = page.getByTestId('past-rounds');
    await expect(past).toBeVisible();
    await past.locator('summary').click();
    await expect(past.getByTestId('past-round').first()).toContainText('2026년 61회');
  });
});
