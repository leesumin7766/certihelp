import { expect, test } from '@playwright/test';
import { createExam, uniq } from './helpers';

test.describe('TC-MANAGE-03 delete an exam', () => {
  test('the exam needs its name typed in; after deletion it is gone from the list and its URL is 404', async ({ page, request }) => {
    const name = uniq('삭제할 시험');
    const exam = await createExam(request, { name });

    await page.goto(`/exams/${exam.id}`);
    await page.getByTestId('exam-delete-toggle').click();
    const confirm = page.getByTestId('exam-delete-confirm');
    await page.getByTestId('exam-delete-confirm-input').fill(`${name}!`);
    await expect(confirm).toBeDisabled();

    await page.getByTestId('exam-delete-confirm-input').fill(name);
    await expect(confirm).toBeEnabled();
    await confirm.click();

    await expect(page).toHaveURL('/study');
    await expect(page.getByTestId('exam-card').filter({ hasText: name })).toHaveCount(0);
    const res = await page.goto(`/exams/${exam.id}`);
    expect(res?.status()).toBe(404);
  });
});
