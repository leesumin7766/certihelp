import { expect, test } from '@playwright/test';
import { E2E_ADMIN, E2E_ADMIN_STORAGE_STATE, E2E_BASE_URL, E2E_USER } from './paths';

test.describe('TC-ADMIN-01 as an admin', () => {
  test.use({ storageState: E2E_ADMIN_STORAGE_STATE, extraHTTPHeaders: { 'x-forwarded-for': '10.0.3.1' } });

  test('admin opens /admin from the nav and sees the summary and the users table', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: '관리 페이지', exact: true }).click();
    await expect(page).toHaveURL(`${E2E_BASE_URL}/admin`);
    await expect(page.getByRole('heading', { name: '관리자', exact: true, level: 1 })).toBeVisible();

    for (const key of ['users', 'exams', 'questions', 'attempts']) {
      await expect(page.getByTestId(`summary-${key}`)).toBeVisible();
    }
    await expect(page.getByTestId('summary-users')).not.toHaveText('0');

    const table = page.getByTestId('admin-users-table');
    await expect(table).toBeVisible();
    const adminRow = page.locator(`[data-testid="user-row"][data-email="${E2E_ADMIN.email}"]`);
    await expect(adminRow).toHaveCount(1);
    await expect(adminRow.getByTestId('user-role')).toHaveText('관리자');
    const userRow = page.locator(`[data-testid="user-row"][data-email="${E2E_USER.email}"]`);
    await expect(userRow).toHaveCount(1);
    await expect(userRow.getByTestId('user-role')).toHaveText('사용자');
  });
});

test.describe('TC-ADMIN-01 as a normal user', () => {
  test.use({ extraHTTPHeaders: { 'x-forwarded-for': '10.0.3.2' } });

  test('a normal user gets 404 on /admin, 403 from the admin API, and sees no 관리 페이지 link', async ({ page, request }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: '관리 페이지', exact: true })).toHaveCount(0);

    const pageRes = await page.goto('/admin');
    expect(pageRes?.status()).toBe(404);

    const list = await request.get('/api/admin/users');
    expect(list.status()).toBe(403);
    expect(await list.json()).toEqual({ error: '관리자만 사용할 수 있습니다.' });

    const promote = await request.post(`/api/admin/users/${encodeURIComponent('someone')}/role`, {
      data: { role: 'admin' },
    });
    expect(promote.status()).toBe(403);
  });
});
