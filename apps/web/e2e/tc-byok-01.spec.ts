import { expect, test } from '@playwright/test';
import { createExam } from './helpers';

test.describe('TC-BYOK-01', () => {
  test('API 키가 없으면 생성 버튼 대신 설정 안내를 보여준다', async ({ page, request }) => {
    const exam = await createExam(request, { subjects: ['데이터베이스'] });
    await page.goto(`/exams/${exam.id}`);

    const notice = page.getByTestId('byok-no-key');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('API 키가 설정되지 않았습니다');
    await expect(notice.getByRole('link', { name: '설정' })).toHaveAttribute('href', '/settings');
    await expect(page.getByTestId('byok-generate')).toHaveCount(0);
    await expect(page.getByTestId('byok-panel')).toHaveCount(0);
  });
});
