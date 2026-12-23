import { expect, test } from '@playwright/test';
import { E2E_BASE_URL, E2E_USER } from './paths';

// Sign-in through the form, from a fresh signed-out context, after the sign-in page has prefetched its links.
// Signs in as the account created by global-setup. Sign-in and sign-up share a rate limit (3 requests per 10 s per
// IP in the production build), so this test does not create an account of its own.
test.use({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-forwarded-for': '10.0.2.5' } });

test.describe('TC-AUTH-05', () => {
  test('sign-in from the sign-in page returns to the page it was sent from and shows the user in the nav', async ({ page }) => {
    await page.goto('/study');
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fstudy$/);
    await page.waitForLoadState('networkidle');

    await page.getByLabel('이메일', { exact: true }).fill(E2E_USER.email);
    await page.getByLabel('비밀번호 (8자 이상)', { exact: true }).fill(E2E_USER.password);
    await page.getByRole('button', { name: '로그인', exact: true }).click();

    await expect(page).toHaveURL(`${E2E_BASE_URL}/study`, { timeout: 10_000 });
    await expect(page.getByTestId('current-user')).toHaveText(E2E_USER.name, { timeout: 10_000 });
    await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible();
    await expect(page.getByRole('link', { name: '로그인', exact: true })).toHaveCount(0);
  });
});
