import { expect, test } from '@playwright/test';
import { E2E_ADMIN_STORAGE_STATE, E2E_BASE_URL } from './paths';
import { createExam, importQuestions, mcq, signUpViaApi, uniq } from './helpers';

test.describe('TC-ADMIN-03', () => {
  test.use({ storageState: E2E_ADMIN_STORAGE_STATE, extraHTTPHeaders: { 'x-forwarded-for': '10.0.3.4' } });

  test('admin deletes a user with an exam and an attempt; the user is gone and their session stops working', async ({
    page,
    browser,
  }) => {
    const victim = {
      name: uniq('삭제 대상'),
      email: `${uniq('victim').replace(/\s+/g, '')}@certihelp.test`,
      password: 'password-888',
    };
    // The victim lives in its own context and keeps the session cookie until the end of the test.
    const victimCtx = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: { cookies: [], origins: [] },
      extraHTTPHeaders: { origin: E2E_BASE_URL, 'x-forwarded-for': '10.0.3.14' },
    });
    try {
      await signUpViaApi(victimCtx.request, victim);
      const exam = await createExam(victimCtx.request, { name: uniq('삭제될 시험') });
      await importQuestions(victimCtx.request, exam.id, [mcq('과목', '삭제될 문항', ['가', '나'], 0)]);
      const started = await victimCtx.request.post('/api/attempts', {
        data: { examId: exam.id, mode: 'practice', count: 1 },
      });
      expect(started.status()).toBe(201);

      const row = page.locator(`[data-testid="user-row"][data-email="${victim.email}"]`);
      await page.goto('/admin');
      await expect(row).toHaveCount(1);
      await expect(row.getByTestId('user-role')).toHaveText('사용자');

      page.once('dialog', (dialog) => void dialog.accept());
      await row.getByRole('button', { name: '삭제' }).click();
      await expect(row).toHaveCount(0);

      // The victim's session no longer works: pages send them to sign-in, and the API answers 401.
      const victimPage = await victimCtx.newPage();
      await victimPage.goto('/study');
      await expect(victimPage).toHaveURL(/\/sign-in\?next=%2Fstudy$/);
      const api = await victimCtx.request.post('/api/exams', { data: { name: '무인증' } });
      expect(api.status()).toBe(401);

      // The password no longer signs in to an account.
      const signIn = await victimCtx.request.post('/api/auth/sign-in/email', {
        headers: { origin: E2E_BASE_URL },
        data: { email: victim.email, password: victim.password },
      });
      expect(signIn.status()).toBe(401);
    } finally {
      await victimCtx.close();
    }
  });
});
