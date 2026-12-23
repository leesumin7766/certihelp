import { expect, test } from '@playwright/test';
import { createExam, importQuestions, mcq, uniq } from './helpers';

// Signed in as the E2E user. Other specs also answer questions for this user, so every check compares before and after.
test.describe('TC-DASH-04 learning stats follow the answers', () => {
  test('answers recorded through the attempt API change the 7-day count and the wrong-note count on the dashboard', async ({
    page,
    request,
  }) => {
    const exam = await createExam(request, { name: uniq('통계 시험') });
    const subject = uniq('통계 과목');
    // Every question's correct answer is choice 0 (see mcq below), so grading needs no extra lookup.
    const saved = await importQuestions(
      request,
      exam.id,
      [1, 2, 3, 4, 5].map((n) => mcq(subject, `통계 문제 ${n}`, ['가', '나', '다'], 0)),
    );
    expect(saved.saved).toBe(5);

    await page.goto('/');
    const before = {
      answered: Number((await page.getByTestId('stat-week-answered').textContent())!.replace(/[^0-9]/g, '')),
      wrong: Number((await page.getByTestId('stat-wrong').textContent())!.replace(/[^0-9]/g, '')),
    };

    // Practice attempt: 3 correct answers, 2 wrong ones.
    const started = await request.post('/api/attempts', { data: { examId: exam.id, mode: 'practice', count: 5 } });
    expect(started.status(), await started.text()).toBe(201);
    const { attemptId, questions } = (await started.json()) as { attemptId: number; questions: { id: number }[] };
    expect(questions).toHaveLength(5);
    for (const [i, q] of questions.entries()) {
      const selected = i < 3 ? 0 : 1; // 0 is correct, 1 is wrong
      const res = await request.post(`/api/attempts/${attemptId}/answers`, { data: { questionId: q.id, selected } });
      expect(res.ok(), await res.text()).toBeTruthy();
    }

    await page.goto('/');
    await expect(page.getByTestId('stat-week-answered')).toHaveText(`${before.answered + 5}개`);
    await expect(page.getByTestId('stat-wrong')).toHaveText(`${before.wrong + 2}개`);
    await expect(page.getByText('날짜별 푼 문제 수')).toBeVisible();
    // The wrong-note link goes to this study space's 오답노트.
    await expect(page.getByRole('link', { name: '오답 다시 풀기' }).first()).toBeVisible();
    await expect(page.locator(`a[href="/exams/${exam.id}/wrong"]`).first()).toBeVisible();
    // The weak-subject list needs at least 5 answers in one subject: this subject has exactly 5.
    await expect(page.getByText(subject)).toBeVisible();
  });
});
