import { expect, test } from '@playwright/test';
import { freshUser } from './fresh-user';
import { importQuestions, mcq } from './helpers';
import { seoulDay, seoulToday } from './dash-helpers';

/** The Monday of this week (Seoul) and the Sunday after it, as "MM.DD". */
function thisWeekLabel(): string {
  const today = seoulToday();
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  const monday = new Date(Date.parse(`${today}T00:00:00Z`) - ((dow + 6) % 7) * 86_400_000);
  const sunday = new Date(monday.getTime() + 6 * 86_400_000);
  const md = (d: Date) => `${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCDate()).padStart(2, '0')}`;
  return `1주차 ${md(monday)}~${md(sunday)}`;
}

test.describe('TC-PLAN-01 주차별 학습 계획', () => {
  test('목표가 8주 뒤면 8주가 나오고 마지막 2주는 실전 대비, 이번 주가 강조되고 답하면 이번 주 진행이 오른다', async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx } = await freshUser(browser, '10.0.7.3');
    try {
      const page = await ctx.newPage();
      const goalRes = await ctx.request.post('/api/goals', {
        data: { certSlug: 'info-processing-engineer', targetDate: seoulDay(56), createStudySpace: true },
      });
      expect(goalRes.status(), await goalRes.text()).toBe(201);
      const goal = (await goalRes.json()) as { goal: { id: number }; examId: number };
      const subjects = ['소프트웨어 설계', '소프트웨어 개발', '데이터베이스 구축', '프로그래밍 언어 활용', '정보시스템 구축관리'];
      await importQuestions(
        ctx.request,
        goal.examId,
        subjects.flatMap((s) => Array.from({ length: 3 }, (_, i) => mcq(s, `${s} 계획 ${i + 1}`, ['가', '나'], 0))),
      );

      await page.goto(`/goals/${goal.goal.id}/plan`);
      await expect(page.getByRole('heading', { name: /정보처리기사 학습 계획/ })).toBeVisible();
      await expect(page.getByTestId('week-row')).toHaveCount(8);
      await expect(page.getByTestId('week-row').filter({ hasText: '실전 대비' })).toHaveCount(2);

      const thisWeek = page.getByTestId('this-week');
      await expect(thisWeek).toBeVisible();
      await expect(thisWeek).toContainText(thisWeekLabel());
      await expect(thisWeek.getByTestId('week-subject-row')).toHaveCount(5);
      // 300 questions over six study weeks: 50 a week, 10 per subject.
      const sw = thisWeek.getByTestId('week-subject-row').filter({ hasText: '소프트웨어 설계' });
      await expect(sw).toContainText('0 / 10');

      // Two answers in 소프트웨어 설계 this week.
      const practice = await ctx.request.post('/api/attempts', {
        data: { examId: goal.examId, mode: 'practice', subject: '소프트웨어 설계', count: 2 },
      });
      expect(practice.status(), await practice.text()).toBe(201);
      const run = (await practice.json()) as { attemptId: number; questions: { id: number }[] };
      for (const q of run.questions) {
        const res = await ctx.request.post(`/api/attempts/${run.attemptId}/answers`, { data: { questionId: q.id, selected: 0 } });
        expect(res.ok()).toBeTruthy();
      }

      await page.reload();
      await expect(page.getByTestId('this-week').getByTestId('week-subject-row').filter({ hasText: '소프트웨어 설계' })).toContainText('2 / 10');
      await expect(page.getByRole('link', { name: '오늘의 연습 시작' }).first()).toHaveAttribute('href', `/exams/${goal.examId}/solve?mode=practice&set=daily`);
      await expect(page.getByRole('link', { name: '실전 모의고사' }).first()).toHaveAttribute('href', `/exams/${goal.examId}/solve?mode=mock&kind=full`);
    } finally {
      await ctx.close();
    }
  });
});
