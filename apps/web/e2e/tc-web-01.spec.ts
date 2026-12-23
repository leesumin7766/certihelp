import { expect, test } from '@playwright/test';
import { uniq } from './helpers';

test.describe('TC-WEB-01', () => {
  test('학습 공간 만들기 폼으로 만든 학습 공간이 목록에 표시된다', async ({ page }) => {
    const name = uniq('정보처리기사 필기');
    await page.goto('/study');
    await page.getByLabel('학습 공간 이름').fill(name);
    await page.getByLabel('과목 (쉼표로 구분)').fill('데이터베이스, 운영체제');
    await page.getByLabel('제한시간(분)').fill('90');
    await page.getByLabel('합격 점수').fill('60');
    await page.getByRole('button', { name: '학습 공간 만들기' }).click();

    const card = page.getByTestId('exam-card').filter({ hasText: name });
    await expect(card).toBeVisible();
    await expect(card).toContainText('데이터베이스, 운영체제');
    await expect(card).toContainText('제한시간 90분');
    await expect(page.getByLabel('학습 공간 이름')).toHaveValue('');
  });
});
