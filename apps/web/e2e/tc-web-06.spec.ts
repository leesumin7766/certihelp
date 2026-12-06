import { expect, test, type Page } from '@playwright/test';
import { choiceByText, createExam, importQuestions, mcq } from './helpers';

const Q = [
  { text: '오답 문제: 정규화 목적', choices: ['갱신 이상 해소', '속도 저하', '중복 증가', '무결성 파괴'], answer: 0 },
  { text: '정답 문제: 외래키 역할', choices: ['참조 무결성', '정렬', '인덱스', '암호화'], answer: 0 },
  { text: '정답 문제: 트랜잭션 원자성', choices: ['전부 또는 전무', '일부 반영', '순서 무관', '지연 반영'], answer: 0 },
];

/** Practice flow: answers each question in whatever order the server gave, then finishes. */
async function solvePractice(page: Page, pick: (text: string) => number) {
  const total = await page.getByTestId('progress').textContent();
  const count = Number(total!.split('/')[1].trim().split(' ')[0]);
  for (let n = 0; n < count; n++) {
    const text = (await page.getByTestId('question-text').textContent())!.trim();
    const qSpec = Q.find((q) => q.text === text)!;
    await choiceByText(page, qSpec.choices[pick(text)]).click();
    await page.getByTestId('check-answer').click();
    await expect(page.getByTestId('result-badge')).toBeVisible();
    if (n < count - 1) {
      await page.getByTestId('next-question').click();
      await expect(page.getByTestId('result-badge')).toHaveCount(0);
    } else {
      await page.getByTestId('finish-practice').click();
    }
  }
}

test.describe('TC-WEB-06', () => {
  test('오답노트에는 틀린 문제만 있고, 다시 맞히면 사라진다', async ({ page, request }) => {
    const exam = await createExam(request);
    await importQuestions(request, exam.id, Q.map((q) => mcq('데이터베이스', q.text, q.choices, q.answer)));

    await page.goto(`/exams/${exam.id}/solve?mode=practice`);
    // The first question is answered wrong, the other two are right.
    await solvePractice(page, (text) => (text.startsWith('오답 문제') ? 1 : 0));
    await expect(page).toHaveURL(/\/attempts\/\d+$/);

    await page.goto(`/exams/${exam.id}/wrong`);
    const items = page.getByTestId('wrong-item');
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText('오답 문제: 정규화 목적');
    await expect(items.first()).toContainText('갱신 이상 해소');

    await page.getByRole('link', { name: '오답 다시 풀기' }).click();
    await expect(page).toHaveURL(new RegExp(`/exams/${exam.id}/solve\\?mode=practice&wrong=1`));
    await expect(page.getByTestId('progress')).toHaveText(/1 \/ 1/);
    await expect(page.getByTestId('question-text')).toHaveText('오답 문제: 정규화 목적');

    // Answer correctly this time.
    await choiceByText(page, '갱신 이상 해소').click();
    await page.getByTestId('check-answer').click();
    await expect(page.getByTestId('result-badge')).toHaveText('정답');
    await page.getByTestId('finish-practice').click();
    await expect(page).toHaveURL(/\/attempts\/\d+$/);

    await page.goto(`/exams/${exam.id}/wrong`);
    await expect(page.getByTestId('wrong-item')).toHaveCount(0);
    await expect(page.getByText('오답이 없습니다.')).toBeVisible();
  });
});
