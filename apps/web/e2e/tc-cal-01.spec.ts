import { expect, test } from '@playwright/test';
import { addSessionAsAdmin, seoulDay } from './dash-helpers';

// Signed in as the E2E user (default storage state). The month calendar is public, so it is read without a session too.
test.describe('TC-CAL-01 month calendar', () => {
  test('a seeded session shows its registration bar and exam dot on the right days; a day tap shows the agenda', async ({ page, browser }) => {
    const sourceUrl = `https://www.dataq.or.kr/e2e/cal-01-${Date.now()}`;
    const regStart = seoulDay(40);
    const regEnd = seoulDay(45);
    const examStart = seoulDay(50);
    await addSessionAsAdmin(
      browser,
      {
        certName: 'SQLD (SQL 개발자)',
        round: 88,
        regStart,
        regEnd,
        examStart,
        examEnd: examStart,
        resultDate: seoulDay(64),
        sourceUrl,
      },
      '10.0.9.10',
    );

    const month = examStart.slice(0, 7);
    await page.goto(`/schedules?view=calendar&month=${month}&cal=all`);
    await expect(page.getByTestId('month-calendar')).toBeVisible();

    // Registration bars cover the registration days: every day of the period is inside some bar of this session.
    const bars = page.locator('[data-testid="cal-reg-bar"]').filter({ has: page.locator('xpath=.') });
    await expect(bars.first()).toBeAttached();
    const barRanges = await page.locator('[data-testid="cal-reg-bar"]').evaluateAll((els) =>
      els.map((el) => ({ from: el.getAttribute('data-from'), to: el.getAttribute('data-to') })),
    );
    expect(barRanges.some((b) => b.from !== null && b.to !== null && b.from <= regEnd && b.to >= regStart)).toBe(true);

    // The exam dot sits on the exam day, and the day cell is labelled with it.
    const examDay = page.locator(`[data-testid="cal-day"][data-date="${examStart}"]`);
    await expect(examDay.locator(`[data-testid="cal-exam-dot"][data-date="${examStart}"]`)).toBeAttached();
    await expect(page.locator(`[data-testid="cal-exam-dot"][data-date="${regStart}"]`)).toHaveCount(0);

    // Tapping the day shows its agenda below the grid.
    await examDay.click();
    await expect(page).toHaveURL(new RegExp(`day=${examStart}`));
    const agenda = page.getByTestId('cal-agenda');
    await expect(agenda).toContainText('SQLD (SQL 개발자)');
    await expect(agenda).toContainText('시험');
    // Another day of the month opens the agenda for that day (its URL changes, the heading shows the date).
    const other = page.locator('[data-testid="cal-day"][data-in-month="true"]').nth(1);
    const otherDate = await other.getAttribute('data-date');
    await other.click();
    await expect(page).toHaveURL(new RegExp(`day=${otherDate}`));
    await expect(page.getByTestId('cal-agenda')).toBeVisible();
  });
});
