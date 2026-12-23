import { expect, test } from '@playwright/test';
import { freshUser } from './fresh-user';
import { adminApi, certIdBySlug, CERT_SLUG } from './bank-helpers';
import { dbQuery } from './fresh-user';
import { seoulDay } from './dash-helpers';

test.describe('TC-STAGE-01 필기 합격 후 실기 준비로 넘어가기', () => {
  test('필기 목표를 합격 처리하면 안내가 뜨고, 실기 목표와 학습 공간이 한 번만 만들어진다', async ({ browser }) => {
    test.setTimeout(120_000);
    // A written round that no other spec uses (2029 round 1). Its practical round is not known, so the date is asked.
    const admin = await adminApi('10.0.7.4');
    try {
      const sessionRes = await admin.post('/api/admin/exam-sessions', {
        data: {
          certId: await certIdBySlug(CERT_SLUG),
          year: 2029,
          round: 1,
          stage: 'written',
          examStart: '2029-01-27',
          sourceUrl: 'https://www.q-net.or.kr/e2e-stage-01',
        },
      });
      expect(sessionRes.status(), await sessionRes.text()).toBe(201);
      const { session } = (await sessionRes.json()) as { session: { id: number } };

      const { ctx, email } = await freshUser(browser, '10.0.7.5');
      try {
        const page = await ctx.newPage();
        const goalRes = await ctx.request.post('/api/goals', {
          data: { certSlug: CERT_SLUG, sessionId: session.id, createStudySpace: true },
        });
        expect(goalRes.status(), await goalRes.text()).toBe(201);
        const { goal } = (await goalRes.json()) as { goal: { id: number } };

        // Mark the written goal as passed on the home page: the prompt appears on its card.
        await page.goto('/');
        // The written goal's card, by its anchor (the practical card's label also contains the round).
        const written = page.locator(`#goal-${goal.id}`);
        await written.getByRole('combobox', { name: '진행 상태' }).selectOption('passed');
        const prompt = written.getByTestId('next-stage-prompt');
        await expect(prompt).toContainText('필기 합격을 축하해요! 실기 준비로 넘어갈까요?');

        // No practical round is known: the card asks for the date in an inline form.
        await prompt.getByRole('button', { name: '실기 준비 시작' }).click();
        const dateInput = written.locator('input[name="practicalDate"]');
        await expect(dateInput).toBeVisible();
        await dateInput.fill(seoulDay(120));
        await written.getByRole('button', { name: '이 날짜로 실기 준비' }).click();

        // The practical goal exists with its own study space; the written card links to it and no longer asks.
        await expect(written.getByTestId('next-stage-linked')).toBeVisible();
        await expect(written.getByTestId('next-stage-prompt')).toHaveCount(0);
        await expect(page.getByTestId('goal-card')).toHaveCount(2);
        // The written card links to the practical card by its anchor.
        const link = written.getByRole('link', { name: '실기 목표 보기' });
        const practicalId = (await link.getAttribute('href'))!;
        const practical = page.locator(practicalId);
        await expect(practical).toHaveAttribute('data-testid', 'goal-card');
        await expect(practical).toContainText('정보처리기사');
        await expect(practical).toContainText('2029년 1회 실기');
        await expect(practical.getByRole('link', { name: '학습 공간 열기' })).toBeVisible();
        await expect(written.getByTestId('goal-dday')).toBeVisible();

        // Asking again changes nothing: the server answers with the existing practical goal.
        const again = await ctx.request.post(`/api/goals/${goal.id}/next-stage`, { data: {} });
        expect(again.status()).toBe(200);
        expect((await again.json()).status).toBe('existing');
        await page.reload();
        await expect(page.getByTestId('goal-card')).toHaveCount(2);

        // Exactly one practical study space was made.
        const rows = await dbQuery(
          `SELECT COUNT(*) AS c FROM exams e JOIN "user" u ON u.id = e.user_id
            WHERE lower(u.email) = lower(?) AND e.name = '정보처리기사 실기'`,
          [email],
        );
        expect(Number(rows[0].c)).toBe(1);
      } finally {
        await ctx.close();
      }
    } finally {
      await admin.dispose();
    }
  });
});
