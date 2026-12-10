import { expect, test } from '@playwright/test';
import { E2E_ADMIN, E2E_ADMIN_STORAGE_STATE, E2E_BASE_URL } from './paths';
import { signUpViaApi, uniq } from './helpers';

test.describe('TC-ADMIN-02', () => {
  test.use({ storageState: E2E_ADMIN_STORAGE_STATE, extraHTTPHeaders: { 'x-forwarded-for': '10.0.3.3' } });

  test('admin promotes a fresh user to admin and back, and cannot change their own role', async ({ page, request, browser }) => {
    const fresh = {
      name: uniq('승격 대상'),
      email: `${uniq('promote').replace(/\s+/g, '')}@certihelp.test`,
      password: 'password-777',
    };
    // The new account signs up in its own browser context, so the admin's cookies are not touched.
    const newUser = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: { cookies: [], origins: [] },
      extraHTTPHeaders: { origin: E2E_BASE_URL, 'x-forwarded-for': '10.0.3.13' },
    });
    try {
      await signUpViaApi(newUser.request, fresh);
    } finally {
      await newUser.close();
    }

    const row = (email: string) => page.locator(`[data-testid="user-row"][data-email="${email}"]`);
    await page.goto('/admin');
    await expect(row(fresh.email)).toHaveCount(1);
    await expect(row(fresh.email).getByTestId('user-role')).toHaveText('사용자');

    await row(fresh.email).getByRole('button', { name: '역할 변경' }).click();
    await expect(row(fresh.email).getByTestId('user-role')).toHaveText('관리자');
    await page.reload();
    await expect(row(fresh.email).getByTestId('user-role')).toHaveText('관리자');

    await row(fresh.email).getByRole('button', { name: '역할 변경' }).click();
    await expect(row(fresh.email).getByTestId('user-role')).toHaveText('사용자');
    await page.reload();
    await expect(row(fresh.email).getByTestId('user-role')).toHaveText('사용자');

    // Own account: the buttons are disabled in the UI ...
    const own = row(E2E_ADMIN.email);
    await expect(own.getByRole('button', { name: '역할 변경' })).toBeDisabled();
    await expect(own.getByRole('button', { name: '삭제' })).toBeDisabled();

    // ... and the API refuses the same change.
    const selfId = await own.getAttribute('data-id');
    expect(selfId).toBeTruthy();
    const demote = await request.post(`/api/admin/users/${selfId}/role`, { data: { role: 'user' } });
    expect(demote.status()).toBe(400);
    expect(await demote.json()).toEqual({ error: '자신의 권한은 변경할 수 없습니다.' });

    const bogus = await request.post(`/api/admin/users/${selfId}/role`, { data: { role: 'owner' } });
    expect(bogus.status()).toBe(400);
  });
});
