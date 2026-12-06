import { expect, test } from '@playwright/test';
import { choiceByText, createExam, importQuestions, mcq } from './helpers';

test.describe('TC-WEB-07', () => {
  test('대시보드 과목별 정답률이 실제 풀이 결과와 일치한다', async ({ page, request }) => {
    const exam = await createExam(request, { subjects: ['자료구조', '네트워크'] });
    const ds = ['스택의 특성은?', '큐의 특성은?', '트리의 특성은?'];
    await importQuestions(request, exam.id, [
      ...ds.map((q) => mcq('자료구조', q, ['LIFO', 'FIFO', '재귀', '정렬'], 0)),
      mcq('네트워크', 'TCP의 특징은?', ['비연결형', '신뢰성 보장', '브로드캐스트', '무연결'], 1),
    ]);

    // Practice only "자료구조": 2 right, 1 wrong.
    await page.goto(`/exams/${exam.id}/solve?mode=practice&subject=${encodeURIComponent('자료구조')}`);
    // Every question's answer is 'LIFO'. Stack and queue are answered right; tree is answered wrong.
    const picks: Record<string, string> = { '스택의 특성은?': 'LIFO', '큐의 특성은?': 'LIFO', '트리의 특성은?': 'FIFO' };
    for (let n = 0; n < ds.length; n++) {
      const text = (await page.getByTestId('question-text').textContent())!.trim();
      await choiceByText(page, picks[text]).click();
      await page.getByTestId('check-answer').click();
      await expect(page.getByTestId('result-badge')).toBeVisible();
      if (n < ds.length - 1) {
        await page.getByTestId('next-question').click();
        await expect(page.getByTestId('result-badge')).toHaveCount(0);
      } else {
        await page.getByTestId('finish-practice').click();
      }
    }
    // 2 of 3 correct -> 67%.
    await expect(page).toHaveURL(/\/attempts\/\d+$/);

    await page.goto(`/exams/${exam.id}`);
    const dataRow = page.getByTestId('subject-row').filter({ has: page.getByRole('rowheader', { name: '자료구조', exact: true }) });
    await expect(dataRow.getByTestId('subject-question-count')).toHaveText('3');
    await expect(dataRow.getByTestId('subject-answered-count')).toHaveText('3');
    await expect(dataRow.getByTestId('subject-correct-rate')).toHaveText('67%');

    const netRow = page.getByTestId('subject-row').filter({ has: page.getByRole('rowheader', { name: '네트워크', exact: true }) });
    await expect(netRow.getByTestId('subject-answered-count')).toHaveText('0');
    await expect(netRow.getByTestId('subject-correct-rate')).toHaveText('-');
  });
});
