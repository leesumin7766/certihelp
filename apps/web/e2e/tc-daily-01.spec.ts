import { expect, test } from '@playwright/test';
import { answerAllAndFinish, dbQuery, freshUser, seoulNoonIso } from './fresh-user';
import { importQuestions, mcq } from './helpers';
import { seoulDay, seoulToday } from './dash-helpers';

test.describe('TC-DAILY-01 오늘의 연습 세트 (복습 · 새 문제)', () => {
  test('어제 틀린 문제는 오늘 복습으로 들어가고, 세트를 끝내면 오늘의 연습 완료가 보인다', async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx } = await freshUser(browser, '10.0.7.2');
    try {
      const page = await ctx.newPage();
      const goalRes = await ctx.request.post('/api/goals', {
        data: { certSlug: 'info-processing-engineer', targetDate: seoulDay(30), createStudySpace: true },
      });
      expect(goalRes.status(), await goalRes.text()).toBe(201);
      const { examId } = (await goalRes.json()) as { examId: number };
      const raws = [
        ...Array.from({ length: 5 }, (_, i) => mcq('소프트웨어 설계', `복습 설계 ${i + 1}`, ['가', '나', '다', '라'], 0)),
        ...Array.from({ length: 5 }, (_, i) => mcq('데이터베이스 구축', `복습 DB ${i + 1}`, ['가', '나', '다', '라'], 0)),
      ];
      await importQuestions(ctx.request, examId, raws);

      // Yesterday: three answers in 소프트웨어 설계, all wrong (choice 1; the answer is choice 0).
      const first = await ctx.request.post('/api/attempts', { data: { examId, mode: 'practice', subject: '소프트웨어 설계', count: 3 } });
      expect(first.status(), await first.text()).toBe(201);
      const wrongRun = (await first.json()) as { attemptId: number; questions: { id: number; question: string }[] };
      for (const q of wrongRun.questions) {
        const res = await ctx.request.post(`/api/attempts/${wrongRun.attemptId}/answers`, { data: { questionId: q.id, selected: 1 } });
        expect(res.ok()).toBeTruthy();
      }
      await ctx.request.post(`/api/attempts/${wrongRun.attemptId}/finish`);
      const yesterday = seoulDay(-1);
      await dbQuery('UPDATE attempt_answers SET answered_at = ? WHERE attempt_id = ?', [seoulNoonIso(yesterday), wrongRun.attemptId]);

      // Today: the strip shows the set with the three reviews.
      await page.goto('/');
      const strip = page.getByTestId('strip-today');
      await expect(strip.getByTestId('daily-count-review')).toHaveText('3');
      await expect(strip.getByTestId('daily-count-fresh')).toHaveText('7');
      await expect(strip.getByTestId('strip-quota')).toHaveText('오늘의 연습 10문제');
      await expect(strip.getByTestId('strip-daily-start')).toHaveText('오늘의 연습 시작');
      await strip.getByTestId('strip-daily-start').click();

      // The practice set starts with the review items (the three wrong questions come first).
      await expect(page).toHaveURL(/\/solve\?mode=practice&set=daily$/);
      // The attempt is created by the page's own request, which lands a moment after the navigation.
      let dailyId = 0;
      await expect
        .poll(async () => {
          const rows = await dbQuery(
            "SELECT id FROM attempts WHERE exam_id = ? AND kind = 'daily' AND finished_at IS NULL ORDER BY id DESC LIMIT 1",
            [examId],
          );
          dailyId = rows[0] ? Number(rows[0].id) : 0;
          return dailyId;
        })
        .toBeGreaterThan(0);
      const ids = (
        await dbQuery('SELECT question_id FROM attempt_questions WHERE attempt_id = ? ORDER BY position', [dailyId])
      ).map((r) => Number(r.question_id));
      expect(ids).toHaveLength(10);
      expect(ids.slice(0, 3).sort()).toEqual(wrongRun.questions.map((q) => q.id).sort());

      // Finish the set (answers through the API), then the strip reads 완료.
      await answerAllAndFinish(ctx, dailyId, ids, 0);
      await page.goto('/');
      const done = page.getByTestId('strip-today');
      await expect(done.getByTestId('strip-daily-done')).toHaveText('오늘의 연습 완료 ✓');
      await expect(done.getByTestId('strip-daily-more')).toHaveText('한 세트 더');
    } finally {
      await ctx.close();
    }
  });
});
