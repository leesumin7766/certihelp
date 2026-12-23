import { expect, test } from '@playwright/test';
import { ensureBankPublished, hideFixtures } from './bank-helpers';
import { seoulDay } from './dash-helpers';

test.describe('TC-BANK-04 a mock exam with shared questions: result and wrong note include them', () => {
  test.afterAll(async () => {
    await hideFixtures('10.0.10.99');
  });

  test('the result page lists the shared questions, and the wrong note keeps the wrong ones', async ({ page, request }) => {
    const bank = await ensureBankPublished('10.0.10.1');
    const goal = await request.post('/api/goals', {
      data: { certSlug: 'info-processing-engineer', targetDate: seoulDay(123), createStudySpace: true },
    });
    const { examId } = (await goal.json()) as { examId: number };

    const started = await (await request.post('/api/attempts', { data: { examId, mode: 'mock' } })).json();
    expect(started.questions.map((q: { id: number }) => q.id).sort()).toEqual(bank.map((b) => b.id).sort());
    // Mock questions carry no answers. Two get 0 and three get 1; the fixture's answers are 0,1,0,2,2, so at least two
    // of them are wrong whatever the random order is.
    const ids: number[] = started.questions.map((q: { id: number }) => q.id);
    for (const [i, id] of ids.entries()) {
      const res = await request.post(`/api/attempts/${started.attemptId}/answers`, { data: { questionId: id, selected: i < 2 ? 0 : 1 } });
      expect(res.ok(), await res.text()).toBeTruthy();
    }
    const finished = await request.post(`/api/attempts/${started.attemptId}/finish`);
    expect(finished.ok()).toBeTruthy();

    await page.goto(`/attempts/${started.attemptId}`);
    await expect(page.getByTestId('result-item')).toHaveCount(5);
    await expect(page.getByTestId('result-item').first()).toContainText('E2E 공용');
    // Shared questions carry the report button on the result page.
    await expect(page.getByTestId(`report-open-${ids[0]}`)).toBeVisible();

    // Wrong note: the wrong ones of this run, all of them shared questions of this study space.
    await page.goto(`/exams/${examId}/wrong`);
    const wrongItems = page.locator('[data-question-id]');
    await expect(wrongItems.first()).toBeVisible();
    const wrongIds = await wrongItems.evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-question-id'))));
    expect(wrongIds.length).toBeGreaterThan(0);
    for (const id of wrongIds) expect(ids).toContain(id);
  });
});
