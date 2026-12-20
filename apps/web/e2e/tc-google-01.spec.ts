import { expect, test } from '@playwright/test';
import { paceSignIn } from './helpers';
import { captureGoogleNavigation, expectGoogleAuthorizeUrl, GOOGLE_REDIRECT_URI } from './google';

// Signed out: the sign-in and sign-up pages show the Google button, and it starts Google sign-in.
test.use({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-forwarded-for': '10.0.6.1' } });

test.describe('TC-GOOGLE-01 Google button on sign-in and sign-up', () => {
  for (const path of ['/sign-in', '/sign-up']) {
    test(`${path} shows "Google로 계속하기" above the email form and starts the Google authorize request`, async ({ page }) => {
      await page.goto(path);
      const button = page.getByRole('button', { name: 'Google로 계속하기', exact: true });
      await expect(button).toBeVisible();
      await expect(page.getByText('또는', { exact: true })).toBeVisible();
      await expect(page.getByLabel('이메일', { exact: true })).toBeVisible();

      await paceSignIn();
      const url = await captureGoogleNavigation(page, () => button.click());
      expectGoogleAuthorizeUrl(url);
      expect(url.searchParams.get('redirect_uri')).toBe(GOOGLE_REDIRECT_URI);
    });
  }
});

test.describe('TC-GOOGLE-04 the implicit-link refusal is explained on the sign-in page', () => {
  test('error=account_not_linked shows the Korean explanation', async ({ page }) => {
    await page.goto('/sign-in?error=account_not_linked');
    await expect(page.getByTestId('google-error')).toHaveText(
      '이미 이메일·비밀번호로 가입된 주소입니다. 이메일로 로그인한 뒤 설정에서 Google 계정을 연결하세요.',
    );
    await expect(page.getByRole('button', { name: 'Google로 계속하기', exact: true })).toBeVisible();
  });
});
