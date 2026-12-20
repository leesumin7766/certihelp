import { expect, test } from '@playwright/test';
import { captureGoogleNavigation, expectGoogleAuthorizeUrl, GOOGLE_REDIRECT_URI } from './google';

// Signed in as the E2E user (email/password account, not linked to Google).
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '10.0.6.5' } });

test.describe('TC-GOOGLE-05 Google account link in /settings', () => {
  test('a signed-in email user sees "Google 계정 연결" and the button starts linking with the Google client', async ({ page }) => {
    await page.goto('/settings');
    await expect(page.getByTestId('google-link')).toBeVisible();
    await expect(page.getByTestId('google-linked')).toHaveCount(0);
    // Email/password account: the password form stays.
    await expect(page.getByTestId('password-form')).toBeVisible();
    await expect(page.getByTestId('no-password')).toHaveCount(0);

    const link = page.getByRole('button', { name: 'Google 계정 연결', exact: true });
    const url = await captureGoogleNavigation(page, () => link.click());
    expectGoogleAuthorizeUrl(url);
    expect(url.searchParams.get('redirect_uri')).toBe(GOOGLE_REDIRECT_URI);
  });
});
