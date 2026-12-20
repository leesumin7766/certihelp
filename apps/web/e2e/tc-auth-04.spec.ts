import { expect, test } from '@playwright/test';
import { E2E_BASE_URL } from './paths';
import { uniq } from './helpers';

// Reproduces the real sign-up flow of a first-time visitor. The sign-in page's nav and links are prefetched while the
// visitor is still signed out, so a client-side navigation after sign-up must not reuse those pre-login payloads.
test.use({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-forwarded-for': '10.0.2.4' } });

test.describe('TC-AUTH-04', () => {
  test('sign-up from the sign-in page reaches / and shows the new user in the nav', async ({ page }) => {
    const name = uniq('가입 흐름');
    const email = `${uniq('auth04').replace(/\s+/g, '')}@certihelp.test`;

    await page.goto('/study');
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fstudy$/);
    // A visitor reads the page before clicking: let the nav links (which prefetch "/" while signed out) settle.
    await page.waitForLoadState('networkidle');

    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '회원가입', exact: true }).click();
    // The nav's 회원가입 link carries no next, so sign-up ends on the dashboard (the default next).
    await expect(page).toHaveURL(/\/sign-up$/);
    await page.waitForLoadState('networkidle');

    await page.getByLabel('이름', { exact: true }).fill(name);
    await page.getByLabel('이메일', { exact: true }).fill(email);
    await page.getByLabel('비밀번호 (8자 이상)', { exact: true }).fill('password-404');
    await page.getByRole('button', { name: '가입하기' }).click();

    await expect(page).toHaveURL(`${E2E_BASE_URL}/`, { timeout: 10_000 });
    await expect(page.getByTestId('current-user')).toHaveText(name, { timeout: 10_000 });
    await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible();
    await expect(page.getByRole('link', { name: '로그인', exact: true })).toHaveCount(0);
  });
});
