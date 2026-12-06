import { expect, test, type Page } from '@playwright/test';
import { choiceByText, createExam, importQuestions, mcq } from './helpers';

// Five questions with known answers. Q4 is answered wrong, Q5 is left unanswered, the other three are right.
const QUESTIONS = [
  { text: 'Q1. 1번 문제', answer: 0 },
  { text: 'Q2. 2번 문제', answer: 1 },
  { text: 'Q3. 3번 문제', answer: 2 },
  { text: 'Q4. 4번 문제', answer: 3 },
  { text: 'Q5. 5번 문제', answer: 0 },
];
const choicesFor = (n: number) => [`Q${n} 보기 A`, `Q${n} 보기 B`, `Q${n} 보기 C`, `Q${n} 보기 D`];

async function currentQuestion(page: Page) {
  return (await page.getByTestId('question-text').textContent())?.trim() ?? '';
}

test.describe('TC-WEB-04', () => {
  test('모의고사: 타이머, 번호판 이동, 일괄 제출 후 정확한 점수', async ({ page, request }) => {
    const exam = await createExam(request, { timeLimitMin: 30, passScore: 60 });
    await importQuestions(
      request,
      exam.id,
      QUESTIONS.map((q, i) => mcq('데이터베이스', q.text, choicesFor(i + 1), q.answer)),
    );

    await page.goto(`/exams/${exam.id}/solve?mode=mock`);
    await expect(page.getByTestId('timer')).toBeVisible();
    await expect(page.getByTestId('timer')).toHaveText(/^(29|30):\d{2}$/);
    await expect(page.getByTestId('q-nav-5')).toBeVisible();

    // Visit each position through the number grid and answer by question text.
    for (let pos = 1; pos <= 5; pos++) {
      await page.getByTestId(`q-nav-${pos}`).click();
      const text = await currentQuestion(page);
      const spec = QUESTIONS.find((q) => q.text === text)!;
      if (text === 'Q5. 5번 문제') continue; // left unanswered
      const pick = text === 'Q4. 4번 문제' ? (spec.answer + 1) % 4 : spec.answer; // wrong on purpose
      await choiceByText(page, choicesFor(QUESTIONS.indexOf(spec) + 1)[pick]).click();
      await expect(page.getByTestId(`q-nav-${pos}`)).toHaveAttribute('aria-label', /답변함/);
    }
    await expect(page.locator('[data-testid^="q-nav-"][aria-label*="미응답"]')).toHaveCount(1);

    await page.getByTestId('submit-exam').click();
    const dialog = page.getByTestId('confirm-dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('unanswered-count')).toHaveText('1');
    await page.getByTestId('confirm-submit').click();

    await expect(page).toHaveURL(/\/attempts\/\d+$/);
    // 3 correct out of 5 questions = 60 points; pass score is 60.
    await expect(page.getByTestId('score')).toHaveText('60');
    await expect(page.getByTestId('correct-count')).toHaveText('3');
  });
});
