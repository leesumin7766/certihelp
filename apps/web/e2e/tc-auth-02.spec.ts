import { expect, test } from '@playwright/test';
import { E2E_BASE_URL } from './paths';
import { createExam, importQuestions, mcq, uniq } from './helpers';

// Runs as the E2E user (the default storage state). User B signs up in a separate browser context.
test.describe('TC-AUTH-02', () => {
  test("another user cannot see, open or write to this user's exam, attempts or API", async ({ browser, request, page }) => {
    const examA = await createExam(request, { name: uniq('A의 시험') });
    await importQuestions(request, examA.id, [mcq('과목', '문항 A', ['가', '나'], 0)]);
    const startRes = await request.post('/api/attempts', { data: { examId: examA.id, mode: 'practice', count: 1 } });
    expect(startRes.status(), await startRes.text()).toBe(201);
    const attemptA = (await startRes.json()).attemptId as number;

    // Playwright applies the project storageState to new contexts too: B must start signed out.
    const contextB = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: { cookies: [], origins: [] },
      extraHTTPHeaders: { 'x-forwarded-for': '10.0.2.2' },
    });
    try {
      const pageB = await contextB.newPage();
      await pageB.goto('/sign-up');
      await pageB.getByLabel('이름', { exact: true }).fill('사용자 B');
      await pageB.getByLabel('이메일', { exact: true }).fill(`${uniq('userb').replace(/\s+/g, '')}@certihelp.test`);
      await pageB.getByLabel('비밀번호 (8자 이상)', { exact: true }).fill('password-456');
      await pageB.getByRole('button', { name: '가입하기' }).click();
      await expect(pageB).toHaveURL(`${E2E_BASE_URL}/`);

      // B's exam list does not contain A's exam.
      await expect(pageB.getByTestId('exam-card').filter({ hasText: examA.name })).toHaveCount(0);

      // Direct URLs to A's exam, its solve page and its attempt result are "not found".
      expect((await pageB.goto(`/exams/${examA.id}`))!.status()).toBe(404);
      expect((await pageB.goto(`/exams/${examA.id}/solve?mode=practice`))!.status()).toBe(404);
      expect((await pageB.goto(`/attempts/${attemptA}`))!.status()).toBe(404);

      // The API answers 404 for A's resources.
      const bRequest = contextB.request;
      const write = await bRequest.post(`/api/exams/${examA.id}/questions`, { data: [mcq('X', '무단', ['a', 'b'], 0)] });
      expect(write.status()).toBe(404);
      const readAttempt = await bRequest.get(`/api/attempts/${attemptA}`);
      expect(readAttempt.status()).toBe(404);
      const abandon = await bRequest.post(`/api/attempts/${attemptA}/abandon`);
      expect(abandon.status()).toBe(404);
    } finally {
      await contextB.close();
    }
  });
});
