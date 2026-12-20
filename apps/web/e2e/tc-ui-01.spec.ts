import { expect, test, type Page } from '@playwright/test';
import { E2E_ADMIN, E2E_ADMIN_STORAGE_STATE, E2E_USER } from './paths';

test.describe('TC-UI-01 as an admin', () => {
  test.use({ storageState: E2E_ADMIN_STORAGE_STATE, extraHTTPHeaders: { 'x-forwarded-for': '10.0.7.1' } });

  test('the nav has exactly one 관리 페이지 link and shows the admin email under the name', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: '관리 페이지', exact: true })).toHaveCount(1);
    await expect(page.getByTestId('current-user')).toHaveText(E2E_ADMIN.name);
    await expect(page.getByTestId('current-user').locator('xpath=..')).toContainText(E2E_ADMIN.email);
  });

  for (const width of [1280, 390]) {
    test(`admin table headers do not wrap at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/admin');
      const table = page.getByTestId('admin-users-table');
      await expect(table).toBeVisible();

      const heights = await table.locator('thead th').evaluateAll((cells) =>
        cells.map((th) => {
          const style = getComputedStyle(th);
          const lineHeight = parseFloat(style.lineHeight);
          const content = th.getBoundingClientRect().height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
          return { text: th.textContent?.trim() ?? '', lines: content / lineHeight };
        }),
      );
      expect(heights.length).toBeGreaterThan(0);
      for (const h of heights) {
        expect(h.lines, `header "${h.text}"`).toBeLessThanOrEqual(1.5);
      }
    });
  }

  test('role badges stay on one line', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/admin');
    const badges = page.getByTestId('user-role');
    await expect(badges.first()).toBeVisible();
    const count = await badges.count();
    for (let i = 0; i < count; i++) {
      const lines = await badges.nth(i).evaluate((el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
      expect(lines).toBeLessThanOrEqual(1.5);
    }
  });
});

test.describe('TC-UI-01 as a normal user', () => {
  test.use({ extraHTTPHeaders: { 'x-forwarded-for': '10.0.7.2' } });

  test('a normal user sees no 관리 페이지 link', async ({ page }: { page: Page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: '관리 페이지', exact: true })).toHaveCount(0);
    await expect(page.getByTestId('current-user')).toHaveText(E2E_USER.name);
  });
});
