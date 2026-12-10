import { expect, test } from '@playwright/test';
import { createExam, importQuestions, mcq } from './helpers';

test.describe('TC-WEB-10', () => {
  test('연습 중 나갔다가 "새로 시작": 이전 응시는 대시보드 최근 목록에서 사라진다', async ({ page, request }) => {
    const exam = await createExam(request, { passScore: 60 });
    await importQuestions(request, exam.id, [
      mcq('데이터베이스', '연습 첫 문제', ['가', '나', '다', '라'], 0),
      mcq('데이터베이스', '연습 둘째 문제', ['가', '나', '다', '라'], 1),
    ]);

    // Answer the first question, then leave the practice run.
    await page.goto(`/exams/${exam.id}/solve?mode=practice`);
    const saved = page.waitForResponse((r) => r.request().method() === 'POST' && /\/api\/attempts\/\d+\/answers$/.test(new URL(r.url()).pathname));
    await page.getByTestId('choice-0').click();
    await page.getByTestId('check-answer').click();
    await saved;
    await expect(page.getByTestId('result-badge')).toBeVisible();
    await page.getByRole('link', { name: '그만두고 대시보드로' }).click();

    // The dashboard offers to continue the unfinished attempt.
    await expect(page).toHaveURL(new RegExp(`/exams/${exam.id}$`));
    const oldRow = page.locator('li', { has: page.getByTestId('resume-link') });
    await expect(oldRow).toHaveCount(1);
    await expect(page.getByTestId('resume-link')).toHaveText('이어서 풀기');
    const oldHref = await oldRow.locator('a').first().getAttribute('href');
    expect(oldHref).toMatch(/^\/attempts\/\d+$/);

    // Opening practice again asks what to do; "새로 시작" ends the old one and starts a new attempt.
    await page.getByTestId('resume-link').click();
    await expect(page.getByTestId('resume-card')).toBeVisible();
    await expect(page.getByTestId('resume-card')).toContainText('1/2 답함');
    await page.getByTestId('restart-btn').click();
    await expect(page.getByTestId('progress')).toHaveText(/^1 \/ 2/);
    await expect(page.getByTestId('result-badge')).toHaveCount(0);

    // Back on the dashboard: the old attempt is gone from the recent list, the new one is listed.
    await page.getByRole('link', { name: '그만두고 대시보드로' }).click();
    await expect(page.getByTestId('resume-link')).toHaveCount(1);
    await expect(page.locator(`a[href="${oldHref}"]`)).toHaveCount(0);
  });
});
