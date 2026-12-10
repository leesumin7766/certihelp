import { expect, test } from '@playwright/test';
import { E2E_BASE_URL } from './paths';
import { paceSignIn, signUpViaApi, uniq } from './helpers';

// Uses its own throwaway account: changing a password revokes the other sessions of that account, and the shared E2E
// user's cookies are used by every other spec.
test.describe('TC-ACCOUNT-01 change password', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('after the change the old password fails to sign in and the new one works', async ({ browser }) => {
    const email = `${uniq('acct01').replace(/\s+/g, '')}@certihelp.test`;
    const oldPassword = 'old-password-111';
    const newPassword = 'new-password-222';
    const ctx = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: { cookies: [], origins: [] },
      extraHTTPHeaders: { origin: E2E_BASE_URL, 'x-forwarded-for': '10.0.5.1' },
    });
    try {
      await signUpViaApi(ctx.request, { name: '비번 변경', email, password: oldPassword });
      const page = await ctx.newPage();
      await page.goto('/settings');
      await page.getByTestId('current-password').fill('wrong-current-1');
      await page.getByTestId('new-password').fill(newPassword);
      await page.getByTestId('confirm-password').fill(newPassword);
      await page.getByTestId('password-save').click();
      await expect(page.getByTestId('password-error')).toHaveText('현재 비밀번호가 올바르지 않습니다.');

      await page.getByTestId('current-password').fill(oldPassword);
      await page.getByTestId('password-save').click();
      await expect(page.getByTestId('password-status')).toBeVisible();
    } finally {
      await ctx.close();
    }

    // Fresh browsers: no cookies. Each sign-in is paced to stay inside the rate limit.
    const signIn = async (password: string) => {
      await paceSignIn();
      const fresh = await browser.newContext({
        baseURL: E2E_BASE_URL,
        storageState: { cookies: [], origins: [] },
        extraHTTPHeaders: { 'x-forwarded-for': '10.0.5.2' },
      });
      const page = await fresh.newPage();
      await page.goto('/sign-in');
      await page.getByLabel('이메일', { exact: true }).fill(email);
      await page.getByLabel('비밀번호 (8자 이상)', { exact: true }).fill(password);
      await page.getByRole('button', { name: '로그인' }).click();
      return { page, close: () => fresh.close() };
    };

    const oldAttempt = await signIn(oldPassword);
    try {
      await expect(oldAttempt.page.locator('p[role="alert"]')).toHaveText('이메일 또는 비밀번호가 올바르지 않습니다.');
    } finally {
      await oldAttempt.close();
    }

    const newAttempt = await signIn(newPassword);
    try {
      await expect(newAttempt.page).toHaveURL(`${E2E_BASE_URL}/`);
      await expect(newAttempt.page.getByTestId('current-user')).toHaveText('비번 변경');
    } finally {
      await newAttempt.close();
    }
  });
});
