import { expect, test } from '@playwright/test';
import { createExam, importQuestions, mcq } from './helpers';

// Phone width: the bottom tab bar is the thing that must not appear during a mock exam.
test.use({ viewport: { width: 390, height: 844 } });

test.describe('TC-NAV-01 no navigation out of a mock exam', () => {
  test('mock: no bottom tabs, 나가기 asks first, and the dashboard offers to resume afterwards', async ({ page, request }) => {
    const exam = await createExam(request, { name: '이탈 방지 시험' });
    await importQuestions(request, exam.id, [
      mcq('데이터베이스', '이탈 문제 1', ['가', '나', '다', '라'], 0),
      mcq('데이터베이스', '이탈 문제 2', ['가', '나', '다', '라'], 0),
    ]);

    await page.goto(`/exams/${exam.id}/solve?mode=mock`);
    await expect(page.getByTestId('solve-header')).toBeVisible();
    await expect(page.getByRole('navigation', { name: '하단 메뉴' })).toHaveCount(0);
    await expect(page.getByTestId('brand-static')).toBeVisible();
    await expect(page.getByRole('link', { name: 'CertiHelp 홈' })).toHaveCount(0);

    // Answer one question so there is something to resume.
    await page.getByTestId('choice-0').click();

    await page.getByTestId('exit-solve').click();
    const dialog = page.getByTestId('exit-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('시험을 중단할까요?');
    await expect(dialog).toContainText('답한 내용은 저장되어 나중에 이어서 풀 수 있습니다.');
    await page.getByTestId('exit-cancel').click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/exams/${exam.id}/solve\\?mode=mock$`));

    await page.getByTestId('exit-solve').click();
    await page.getByTestId('exit-confirm').click();
    await expect(page).toHaveURL(new RegExp(`/exams/${exam.id}$`));
    await expect(page.getByTestId('resume-link')).toHaveText('이어서 풀기');
    // The bottom tabs are back on the dashboard.
    await expect(page.getByRole('navigation', { name: '하단 메뉴' })).toBeVisible();
  });

  test('practice: 나가기 leaves at once, without a dialog', async ({ page, request }) => {
    const exam = await createExam(request, { name: '연습 나가기' });
    await importQuestions(request, exam.id, [mcq('데이터베이스', '나가기 연습 문제', ['가', '나'], 0)]);
    await page.goto(`/exams/${exam.id}/solve?mode=practice`);
    await expect(page.getByTestId('exit-dialog')).toHaveCount(0);
    await page.getByTestId('exit-solve').click();
    await expect(page).toHaveURL(new RegExp(`/exams/${exam.id}$`));
  });
});
