import { expect, test } from '@playwright/test';
import { E2E_BASE_URL } from './paths';
import { uniq } from './helpers';

// Starts signed out: every page must send the visitor to the sign-in page.
test.use({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-forwarded-for': '10.0.2.1' } });

test.describe('TC-AUTH-01', () => {
  test('signed-out visitors are sent to /sign-in, sign-up lands on /, and sign-out protects pages again', async ({
    page,
  }) => {
    // The dashboard (/) is public; a protected page (/study) still sends the visitor to sign-in.
    await page.goto('/study');
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fstudy$/);

    await page.goto('/sign-up');
    await page.getByLabel('이름', { exact: true }).fill('가입 테스트');
    await page.getByLabel('이메일', { exact: true }).fill(`${uniq('auth01').replace(/\s+/g, '')}@certihelp.test`);
    await page.getByLabel('비밀번호 (8자 이상)', { exact: true }).fill('password-123');
    await page.getByRole('button', { name: '가입하기' }).click();

    await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
    await expect(page.getByTestId('current-user')).toHaveText('가입 테스트');

    await page.getByRole('button', { name: '로그아웃' }).click();
    await expect(page).toHaveURL(/\/sign-in/);

    await page.goto('/settings');
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fsettings$/);
  });
});
