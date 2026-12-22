import { expect, test } from '@playwright/test';
import { E2E_ADMIN_STORAGE_STATE, E2E_BASE_URL } from './paths';
import { ensureBankPublished, hideFixtures } from './bank-helpers';
import { seoulDay } from './dash-helpers';

test.describe('TC-BANK-03 a user reports a shared question; the admin resolves it', () => {
  test.afterAll(async () => {
    await hideFixtures('10.0.9.99');
  });

  test('report dialog: one open report per user; the admin sees it in 신고 and resolves it', async ({ page, request, browser }) => {
    await ensureBankPublished('10.0.9.1');
    const goal = await request.post('/api/goals', {
      data: { certSlug: 'info-processing-engineer', targetDate: seoulDay(122), createStudySpace: true },
    });
    const { examId } = (await goal.json()) as { examId: number };
    await page.goto(`/exams/${examId}/solve?mode=practice`);
    const question = page.locator('article[data-question-id]');
    await expect(question.getByTestId('question-text')).toBeVisible();
    const qid = await question.getAttribute('data-question-id');
    expect(qid).not.toBeNull();

    await page.getByTestId(`report-open-${qid}`).click();
    const dialog = page.getByTestId('report-dialog');
    await expect(dialog).toBeVisible();
    await page.getByTestId('report-reason-wrong_answer').check();
    await page.getByTestId('report-comment').fill('정답 번호가 이상해요 (E2E)');
    await page.getByTestId('report-submit').click();
    await expect(page.getByTestId('report-done')).toContainText('신고가 접수되었습니다');

    // A second open report on the same question is refused.
    await page.getByRole('button', { name: '닫기' }).click();
    await page.getByTestId(`report-open-${qid}`).click();
    await page.getByTestId('report-reason-typo').check();
    await page.getByTestId('report-submit').click();
    await expect(page.getByTestId('report-error')).toContainText('이미 신고했습니다');

    // The admin sees it in 신고 and resolves it.
    const adminCtx = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: E2E_ADMIN_STORAGE_STATE,
      extraHTTPHeaders: { 'x-forwarded-for': '10.0.9.2' },
    });
    try {
      const admin = await adminCtx.newPage();
      await admin.goto('/admin?tab=bank');
      const item = admin.getByTestId('report-item').filter({ hasText: '정답 번호가 이상해요 (E2E)' });
      await expect(item).toBeVisible();
      await expect(item).toContainText('정답이 틀렸어요');
      await item.getByRole('button', { name: '해결' }).click();
      await expect(admin.getByTestId('report-item').filter({ hasText: '정답 번호가 이상해요 (E2E)' })).toHaveCount(0);
    } finally {
      await adminCtx.close();
    }
  });
});
