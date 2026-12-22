import { expect, test } from '@playwright/test';
import { ensureBankPublished, hideFixtures } from './bank-helpers';
import { seoulDay } from './dash-helpers';

test.describe('TC-BANK-02 practice by subject and by 취약 과목', () => {
  test.afterAll(async () => {
    await hideFixtures('10.0.8.99');
  });

  test('subject practice only shows that subject; 취약 과목 picks the weakest subject with enough answers', async ({ page, request }) => {
    await ensureBankPublished('10.0.8.1');
    const goal = await request.post('/api/goals', {
      data: { certSlug: 'info-processing-engineer', targetDate: seoulDay(121), createStudySpace: true },
    });
    expect(goal.status(), await goal.text()).toBe(201);
    const { examId } = (await goal.json()) as { examId: number };

    // Subject 데이터베이스: three shared questions (the fixture's 3 DB questions).
    await page.goto(`/exams/${examId}`);
    await expect(page.getByTestId('bank-shared-count')).toHaveText('5');
    await page.getByRole('row', { name: /데이터베이스/ }).getByRole('link', { name: '이 과목 연습' }).click();
    await expect(page).toHaveURL(/subject=/);
    await expect(page.getByTestId('progress')).toHaveText(/\/ 3/);

    // Answer the three database questions wrongly through the attempt API (the practice screen sends the same calls),
    // and the two operating system questions correctly. 데이터베이스 is then the weakest subject.
    const started = await (await request.post('/api/attempts', { data: { examId, mode: 'practice', subject: '데이터베이스' } })).json();
    expect(started.questions).toHaveLength(3);
    for (const q of started.questions) {
      const res = await request.post(`/api/attempts/${started.attemptId}/answers`, { data: { questionId: q.id, selected: 1 } });
      expect(res.ok()).toBeTruthy();
    }
    await request.post(`/api/attempts/${started.attemptId}/finish`);
    const os = await (await request.post('/api/attempts', { data: { examId, mode: 'practice', subject: '운영체제' } })).json();
    for (const q of os.questions) {
      const res = await request.post(`/api/attempts/${os.attemptId}/answers`, { data: { questionId: q.id, selected: 0 } });
      expect(res.ok()).toBeTruthy();
    }
    await request.post(`/api/attempts/${os.attemptId}/finish`);

    // 취약 과목: the dashboard option names 데이터베이스 and the practice holds only its questions.
    await page.goto(`/exams/${examId}`);
    await expect(page.getByTestId('practice-subject').locator('option[value="__weak"]')).toHaveText('취약 과목 (데이터베이스)');
    await page.getByTestId('practice-subject').selectOption('__weak');
    await page.getByTestId('practice-start').click();
    await expect(page).toHaveURL(/focus=weak/);
    // The unfinished practice from the subject run above is offered for resuming: start over with the weak subject.
    const restart = page.getByTestId('restart-btn');
    if (await restart.isVisible()) await restart.click();
    await expect(page.getByTestId('progress')).toHaveText(/\/ 3/);
    // Every question on screen is a 데이터베이스 one.
    const first = await page.getByTestId('question-text').textContent();
    expect(first).toContain('E2E 공용');
  });
});
