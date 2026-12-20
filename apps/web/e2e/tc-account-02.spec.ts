import { expect, test } from '@playwright/test';
import { E2E_BASE_URL } from './paths';
import { paceSignIn, signUpViaApi, uniq } from './helpers';

test.describe('TC-ACCOUNT-02 delete own account', () => {
  test('the account needs its email and password; afterwards the session is gone and sign-in fails', async ({ browser }) => {
    const email = `${uniq('acct02').replace(/\s+/g, '')}@certihelp.test`;
    const password = 'delete-me-333';
    const ctx = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: { cookies: [], origins: [] },
      extraHTTPHeaders: { origin: E2E_BASE_URL, 'x-forwarded-for': '10.0.6.1' },
    });
    try {
      await signUpViaApi(ctx.request, { name: '삭제 테스트', email, password });
      const page = await ctx.newPage();
      await page.goto('/settings');
      await page.getByTestId('delete-account-open').click();
      await page.getByTestId('delete-email').fill(email);
      await page.getByTestId('delete-password').fill('wrong-password-9');
      await page.getByTestId('delete-account-confirm-button').click();
      await expect(page.getByTestId('delete-error')).toHaveText('현재 비밀번호가 올바르지 않습니다.');

      await page.getByTestId('delete-password').fill(password);
      await page.getByTestId('delete-account-confirm-button').click();
      await expect(page).toHaveURL(/\/sign-in/);

      // The session cookie is gone: protected pages send the visitor to sign-in again.
      await page.goto('/settings');
      await expect(page).toHaveURL(/\/sign-in\?next=%2Fsettings$/);
    } finally {
      await ctx.close();
    }

    await paceSignIn();
    const fresh = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: { cookies: [], origins: [] },
      extraHTTPHeaders: { 'x-forwarded-for': '10.0.6.2' },
    });
    try {
      const page = await fresh.newPage();
      await page.goto('/sign-in');
      await page.getByLabel('이메일', { exact: true }).fill(email);
      await page.getByLabel('비밀번호 (8자 이상)', { exact: true }).fill(password);
      await page.getByRole('button', { name: '로그인' }).click();
      await expect(page.locator('p[role="alert"]')).toHaveText('이메일 또는 비밀번호가 올바르지 않습니다.');
    } finally {
      await fresh.close();
    }
  });
});
