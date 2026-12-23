import { expect, test } from '@playwright/test';
import { createExam, uniq } from './helpers';

test.describe('TC-MANAGE-01 edit exam fields', () => {
  test('the edited name, time limit and pass score show on the dashboard and in the exam list', async ({ page, request }) => {
    const exam = await createExam(request, { name: uniq('수정 전 시험'), timeLimitMin: 60, passScore: 60 });
    const newName = uniq('수정 후 시험');

    await page.goto(`/exams/${exam.id}`);
    await page.getByTestId('exam-edit-toggle').click();
    await page.getByTestId('exam-edit-name').fill(newName);
    await page.getByTestId('exam-edit-subjects').fill('데이터베이스, 운영체제');
    await page.getByTestId('exam-edit-time').fill('45');
    await page.getByTestId('exam-edit-pass').fill('75');
    await page.getByTestId('exam-edit-save').click();

    await expect(page.getByTestId('exam-edit-form')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: newName })).toBeVisible();
    await expect(page.getByText('과목 데이터베이스, 운영체제 · 제한시간 45분 · 합격 75점')).toBeVisible();

    await page.goto('/study');
    await expect(page.getByTestId('exam-card').filter({ hasText: newName })).toContainText('제한시간 45분');
  });
});
