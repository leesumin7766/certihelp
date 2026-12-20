import { expect, test } from '@playwright/test';
import { createExam, createSummary, uniq } from './helpers';

test.describe('TC-MANAGE-04 delete a summary', () => {
  test('confirming the delete removes the summary and returns to the list', async ({ page, request }) => {
    const exam = await createExam(request, { name: uniq('요약 삭제 시험') });
    const title = uniq('지울 요약본');
    const summary = await createSummary(request, exam.id, { title, markdown: '# 요약\n\n- 한 줄' });

    await page.goto(`/exams/${exam.id}/summaries/${summary.id}`);
    await page.getByTestId('summary-delete').click();
    await expect(page.getByTestId('summary-delete-confirm')).toBeVisible();
    await page.getByTestId('summary-delete-yes').click();

    await expect(page).toHaveURL(`/exams/${exam.id}/summaries`);
    await expect(page.getByTestId('summary-item').filter({ hasText: title })).toHaveCount(0);
  });
});
