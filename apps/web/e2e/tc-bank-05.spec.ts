import { expect, test } from '@playwright/test';
import { ensureBankPublished, hideFixtures } from './bank-helpers';
import { seoulDay } from './dash-helpers';

test.describe('TC-BANK-05 a user cannot edit or delete a shared question', () => {
  test.afterAll(async () => {
    // The last bank spec leaves the shared bank hidden for everyone else.
    await hideFixtures('10.0.11.99');
  });

  test('no edit or delete controls on shared rows, and the API refuses with 403', async ({ page, request }) => {
    const bank = await ensureBankPublished('10.0.11.1');
    const goal = await request.post('/api/goals', {
      data: { certSlug: 'info-processing-engineer', targetDate: seoulDay(124), createStudySpace: true },
    });
    const { examId } = (await goal.json()) as { examId: number };

    await page.goto(`/exams/${examId}`);
    await page.getByText('5개 문제 펼쳐 보기').click();
    const shared = page.locator('[data-testid="question-item"][data-source="shared"]');
    await expect(shared).toHaveCount(5);
    await expect(shared.first().getByTestId('shared-badge')).toHaveText('공용');
    await expect(shared.first().getByRole('button', { name: '수정' })).toHaveCount(0);
    await expect(shared.first().getByRole('button', { name: '삭제' })).toHaveCount(0);
    await expect(page.locator('[data-source="shared"] [data-testid^="question-edit-"]')).toHaveCount(0);

    const id = bank[0].id;
    const patch = await request.patch(`/api/questions/${id}`, {
      data: { subject: '데이터베이스', type: 'multiple_choice', question: '고친 문제', choices: ['a', 'b'], answer: 0, explanation: '', difficulty: 'easy' },
    });
    expect(patch.status()).toBe(403);
    const del = await request.delete(`/api/questions/${id}`);
    expect(del.status()).toBe(403);
    // Still unchanged on the page.
    await expect(page.getByText('E2E 공용 1')).toBeVisible();
  });
});
