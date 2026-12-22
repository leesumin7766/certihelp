import { expect, test } from '@playwright/test';
import { freshUser } from './fresh-user';
import { importQuestions, mcq } from './helpers';
import { seoulDay } from './dash-helpers';

const SUBJECTS = ['소프트웨어 설계', '소프트웨어 개발', '데이터베이스 구축', '프로그래밍 언어 활용', '정보시스템 구축관리'];
// Fewer than the certification asks for in every subject: 데이터베이스 구축 has only two questions.
const COUNTS: Record<string, number> = {
  '소프트웨어 설계': 3,
  '소프트웨어 개발': 3,
  '데이터베이스 구축': 2,
  '프로그래밍 언어 활용': 3,
  '정보시스템 구축관리': 3,
};

test.describe('TC-MOCK-01 실전 형식 모의고사 (정보처리기사 학습 공간)', () => {
  test('빠른 모의고사는 과목 순서대로 묶여 나오고, 문제 부족 안내와 과목별 표가 보인다', async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx } = await freshUser(browser, '10.0.7.1');
    try {
      const page = await ctx.newPage();
      const goalRes = await ctx.request.post('/api/goals', {
        data: { certSlug: 'info-processing-engineer', targetDate: seoulDay(60), createStudySpace: true },
      });
      expect(goalRes.status(), await goalRes.text()).toBe(201);
      const { examId } = (await goalRes.json()) as { examId: number };
      const raws = SUBJECTS.flatMap((s) => Array.from({ length: COUNTS[s] }, (_, i) => mcq(s, `${s} 모의 ${i + 1}`, ['가', '나', '다', '라'], 0)));
      expect((await importQuestions(ctx.request, examId, raws)).saved).toBe(14);

      // The study space: both buttons with their numbers, and the shortage note.
      await page.goto(`/exams/${examId}`);
      await expect(page.getByTestId('mock-full')).toHaveText('실전 모의고사 (14문항 · 150분)');
      await expect(page.getByTestId('mock-quick')).toHaveText('빠른 모의고사 (14문항 · 21분)');
      await expect(page.getByTestId('mock-shortage')).toContainText('데이터베이스 구축은 20문항 중 2문항만 출제됩니다 (문제 부족)');

      // The quick mock: questions grouped by subject, in the certification's order.
      await page.getByTestId('mock-quick').click();
      await expect(page).toHaveURL(/\/solve\?mode=mock&kind=quick$/);
      await expect(page.getByTestId('timer')).toBeVisible();
      await expect(page.getByTestId('subject-label').first()).toHaveText('과목 1/5 · 소프트웨어 설계');
      await expect(page.getByTestId('q-nav-subject')).toHaveText([
        '1. 소프트웨어 설계',
        '2. 소프트웨어 개발',
        '3. 데이터베이스 구축',
        '4. 프로그래밍 언어 활용',
        '5. 정보시스템 구축관리',
      ]);
      await expect(page.getByTestId('q-nav-14')).toBeVisible();
      await expect(page.getByTestId('q-nav-15')).toHaveCount(0);

      // Answer all 14 (choice 0 is right in every question), then submit.
      for (let i = 0; i < 14; i++) {
        await page.getByTestId('choice-0').click();
        if (i < 13) await page.getByTestId('next-question').click();
      }
      await page.getByTestId('submit-exam').click();
      await page.getByTestId('confirm-submit').click();
      await expect(page).toHaveURL(/\/attempts\/\d+$/);
      await expect(page.getByTestId('subject-row')).toHaveCount(5);
      await expect(page.getByTestId('subject-row').filter({ hasText: '데이터베이스 구축' })).toContainText('2 / 2');
    } finally {
      await ctx.close();
    }
  });
});
