import { expect, test } from '@playwright/test';

// Narrow screen: the navigation and the dashboard cards must wrap by word, never by character.
test.use({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: { 'x-forwarded-for': '10.0.8.6' } });

/** Rendered lines of each element (height / line height), like TC-UI-01 measures the admin table. */
async function linesOf(locator: ReturnType<import('@playwright/test').Page['locator']>): Promise<number[]> {
  return locator.evaluateAll((els) =>
    els.map((el) => {
      const style = getComputedStyle(el);
      const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
      const content = el.getBoundingClientRect().height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      return content / lineHeight;
    }),
  );
}

test.describe('TC-DASH-06 390px layout', () => {
  test('nav links stay on one line and dashboard headings wrap by word, with no horizontal scrolling', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '이번 달 일정' })).toBeVisible();

    // Phones use the bottom tab bar: five labelled items, each on one line.
    const tabLinks = page.locator('nav[aria-label="하단 메뉴"] > ul > li > a');
    expect(await tabLinks.count()).toBe(4); // 홈, 일정, 내 학습, 안내 (더보기 is a menu)
    // Each label is one line of text (the icon sits above it, so the box height alone says nothing about wrapping).
    const labelLines = await tabLinks.evaluateAll((els) =>
      els.map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el.lastChild as Node);
        return new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top))).size;
      }),
    );
    for (const lines of labelLines) expect(lines).toBeLessThanOrEqual(1);

    const headings = page.locator('main h2, main h3');
    const headingLines = await linesOf(headings);
    expect(headingLines.length).toBeGreaterThan(0);
    for (const lines of headingLines) expect(lines).toBeLessThanOrEqual(2.5);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('the schedule cards on narrow screens are readable and the status badges stay on one line', async ({ page }) => {
    await page.goto('/schedules');
    await expect(page.getByTestId('schedule-cards')).toBeVisible();
    const badges = page.getByTestId('schedule-cards').getByTestId('reg-status');
    const count = await badges.count();
    for (let i = 0; i < count; i++) {
      const lines = await badges.nth(i).evaluate((el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
      expect(lines).toBeLessThanOrEqual(1.5);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
