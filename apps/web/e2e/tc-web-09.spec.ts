import { expect, test, type Page } from '@playwright/test';
import { choiceByText, createExam, importQuestions, mcq } from './helpers';

// Four questions. The first two are answered correctly before the reload; the last two are never answered.
const QUESTIONS = [
  { text: 'R1. 첫 문제', answer: 0 },
  { text: 'R2. 둘째 문제', answer: 1 },
  { text: 'R3. 셋째 문제', answer: 2 },
  { text: 'R4. 넷째 문제', answer: 3 },
];
const choicesFor = (n: number) => [`R${n} 보기 A`, `R${n} 보기 B`, `R${n} 보기 C`, `R${n} 보기 D`];

/** Opens the question at a grid position, picks its correct choice, and waits until the server has saved it. */
async function answerCorrectlyAt(page: Page, pos: number) {
  await page.getByTestId(`q-nav-${pos}`).click();
  const text = ((await page.getByTestId('question-text').textContent()) ?? '').trim();
  const spec = QUESTIONS.find((q) => q.text === text)!;
  const n = QUESTIONS.indexOf(spec) + 1;
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'POST' && /\/api\/attempts\/\d+\/answers$/.test(new URL(r.url()).pathname),
  );
  await choiceByText(page, choicesFor(n)[spec.answer]).click();
  await saved;
  await expect(page.getByTestId(`q-nav-${pos}`)).toHaveAttribute('aria-label', /답변함/);
}

test.describe('TC-WEB-09', () => {
  test('모의고사 새로고침 후 이어 풀기: 답은 남고, 타이머는 원래 시작 시각 기준', async ({ page, request }) => {
    const exam = await createExam(request, { timeLimitMin: 30, passScore: 60 });
    await importQuestions(
      request,
      exam.id,
      QUESTIONS.map((q, i) => mcq('데이터베이스', q.text, choicesFor(i + 1), q.answer)),
    );

    await page.goto(`/exams/${exam.id}/solve?mode=mock`);
    await expect(page.getByTestId('timer')).toBeVisible();
    await answerCorrectlyAt(page, 1);
    await answerCorrectlyAt(page, 2);

    await page.reload();
    await expect(page.getByTestId('resume-card')).toBeVisible();
    await expect(page.getByTestId('resume-card')).toContainText('2/4 답함');
    await page.getByTestId('resume-btn').click();

    // The two answers are restored in the grid; the other two are still open.
    await expect(page.getByTestId('q-nav-1')).toHaveAttribute('aria-label', /답변함/);
    await expect(page.getByTestId('q-nav-2')).toHaveAttribute('aria-label', /답변함/);
    await expect(page.getByTestId('q-nav-3')).toHaveAttribute('aria-label', /미응답/);
    await expect(page.getByTestId('q-nav-4')).toHaveAttribute('aria-label', /미응답/);
    // The clock counts down from the original start time, so it is below the full 30:00.
    await expect(page.getByTestId('timer')).toHaveText(/^29:\d{2}$/);

    await page.getByTestId('submit-exam').click();
    await expect(page.getByTestId('unanswered-count')).toHaveText('2');
    await page.getByTestId('confirm-submit').click();

    await expect(page).toHaveURL(/\/attempts\/\d+$/);
    // 2 correct of 4 questions = 50 points, using only the answers given before the reload.
    await expect(page.getByTestId('score')).toHaveText('50');
    await expect(page.getByTestId('correct-count')).toHaveText('2');
  });
});
