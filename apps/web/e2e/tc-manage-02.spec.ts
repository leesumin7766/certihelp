import { expect, test } from '@playwright/test';
import { createExam, importQuestions, mcq, uniq } from './helpers';

test.describe('TC-MANAGE-02 edit and delete a question', () => {
  test('an invalid edit shows a Korean reason; a valid edit is saved; a deleted question leaves the count', async ({ page, request }) => {
    const exam = await createExam(request, { name: uniq('문제 관리 시험') });
    const first = uniq('수정할 문제');
    const second = uniq('삭제할 문제');
    await importQuestions(request, exam.id, [
      mcq('DB', first, ['가', '나', '다', '라'], 0, '처음 해설'),
      mcq('DB', second, ['가', '나'], 1),
    ]);

    await page.goto(`/exams/${exam.id}`);
    await expect(page.getByTestId('question-count')).toHaveText('2');
    await page.getByText('2개 문제 펼쳐 보기').click();

    const item = page.getByTestId('question-item').filter({ hasText: first });
    await item.getByRole('button', { name: '수정' }).click();
    const form = page.getByTestId(new RegExp('^question-edit-form-'));
    await form.getByTestId('question-edit-answer').fill('7');
    await form.getByTestId('question-edit-save').click();
    await expect(form.getByTestId('question-edit-error')).toContainText('정답 번호(7)가 보기 범위(0-3)를 벗어났습니다');

    const edited = uniq('수정된 문제');
    await form.getByTestId('question-edit-text').fill(edited);
    await form.getByTestId('question-edit-answer').fill('2');
    await form.getByTestId('question-edit-save').click();
    await expect(page.getByTestId('question-item').filter({ hasText: edited })).toBeVisible();

    await page.getByTestId('question-item').filter({ hasText: second }).getByRole('button', { name: '삭제' }).click();
    await page.getByRole('button', { name: '정말 삭제' }).click();
    await expect(page.getByTestId('question-count')).toHaveText('1');
    await expect(page.getByTestId('question-item').filter({ hasText: second })).toHaveCount(0);
  });
});
