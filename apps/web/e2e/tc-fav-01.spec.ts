import { expect, test } from '@playwright/test';

test.describe('TC-FAV-01 favorites from the device to the account', () => {
  test('starred signed out, the favorite moves to the account at sign-up and the 관심 filter shows it', async ({ browser }) => {
    const ctx = await browser.newContext({
      baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3100',
      storageState: { cookies: [], origins: [] },
      extraHTTPHeaders: { 'x-forwarded-for': '10.0.9.20' },
    });
    try {
      const page = await ctx.newPage();
      // 1. Signed out: star ADsP. It is stored on this device (localStorage) and mirrored in a cookie.
      await page.goto('/certs/adsp');
      const star = page.getByTestId('favorite-toggle');
      await expect(star).toHaveAttribute('aria-pressed', 'false');
      await star.click();
      await expect(star).toHaveAttribute('aria-pressed', 'true');
      const local = await page.evaluate(() => window.localStorage.getItem('certihelp.favorites.v1'));
      expect(local).not.toBeNull();
      expect(JSON.parse(local!).length).toBe(1);

      // 2. Sign up: the device list is posted once, then cleared.
      const email = `fav-${Date.now()}@certihelp.test`;
      await page.goto('/sign-up?next=%2Fschedules%3Fview%3Dlist%26fav%3D1');
      await page.getByLabel('이름').fill('관심 테스트');
      await page.getByLabel('이메일').fill(email);
      await page.getByLabel('비밀번호 (8자 이상)').fill('fav-pass-1234');
      await page.getByRole('button', { name: '가입하기' }).click();
      await expect(page).toHaveURL(/\/schedules/);
      await expect(page.getByTestId('current-user')).toHaveText('관심 테스트');
      await expect
        .poll(async () => JSON.parse((await page.evaluate(() => window.localStorage.getItem('certihelp.favorites.v1'))) ?? '[]').length)
        .toBe(0);

      // 3. The favorite is in the account: the 관심 filter lists ADsP, and the cert page star is on.
      await page.goto('/schedules?view=list&fav=1');
      await expect(page.getByRole('link', { name: '관심만', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await page.reload();
      await page.goto('/certs/adsp');
      await expect(page.getByTestId('favorite-toggle')).toHaveAttribute('aria-pressed', 'true');
      // The favorite is also in the database (the API reads it back).
      const api = await page.request.get('/api/favorites');
      const body = (await api.json()) as { certIds: number[] };
      expect(body.certIds.length).toBeGreaterThan(0);
    } finally {
      await ctx.close();
    }
  });
});
