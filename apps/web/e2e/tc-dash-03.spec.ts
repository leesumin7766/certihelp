import { expect, test } from '@playwright/test';
import { E2E_BASE_URL } from './paths';
import { addSessionAsAdmin, seoulDay, sessionCard } from './dash-helpers';

// Signed in as the E2E user (default storage state).
test.describe('TC-DASH-03 prepare for an exam', () => {
  test('이 시험 준비하기 creates a goal with D-day and a study space prefilled from SQLD', async ({ page, browser }) => {
    const sourceUrl = `https://www.dataq.or.kr/e2e/dash-03-${Date.now()}`;
    await addSessionAsAdmin(
      browser,
      {
        certName: 'SQLD (SQL 개발자)',
        round: 82,
        regStart: seoulDay(-1),
        regEnd: seoulDay(10),
        examStart: seoulDay(30),
        examEnd: seoulDay(30),
        resultDate: seoulDay(45),
        sourceUrl,
      },
      '10.0.8.30',
    );

    await page.goto('/');
    await sessionCard(page, sourceUrl).getByRole('link', { name: '이 시험 준비하기' }).click();
    await expect(page).toHaveURL(/\/certs\/sqld\?session=\d+#prepare$/);

    // The session is preselected; the form creates the goal and the study space.
    const form = page.getByRole('form', { name: '목표 시험 등록' });
    await expect(form.locator('label:has(input[type=radio]:checked)')).toContainText(`${seoulDay(0).slice(0, 4)}년 82회`);
    await expect(form.getByRole('checkbox')).toBeChecked();
    await form.getByRole('button', { name: '목표 시험 등록하기' }).click();
    await expect(page.getByRole('status').filter({ hasText: '목표 시험이 등록되었습니다' })).toBeVisible();
    const studyLink = page.getByRole('link', { name: '학습 공간 열기' });
    const examHref = await studyLink.getAttribute('href');
    expect(examHref).toMatch(/^\/exams\/\d+$/);

    // The dashboard D-day card: 30 days to the exam, linked to the study space.
    await page.goto('/');
    const goal = page.getByTestId('goal-card').filter({ hasText: `${seoulDay(0).slice(0, 4)}년 82회` });
    await expect(goal).toBeVisible();
    await expect(goal.getByTestId('goal-dday')).toHaveText('D-30');
    await expect(goal.getByRole('link', { name: '학습 공간 열기' })).toHaveAttribute('href', examHref!);

    // The study space carries the SQLD subjects, time limit and pass score.
    await page.goto(examHref!);
    await expect(page.getByText('과목 데이터 모델링의 이해, SQL 기본과 활용 · 제한시간 90분 · 합격 평균 60점·과목 40점')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'SQLD (SQL 개발자)' })).toBeVisible();

    // The old exam list path now lands on the study list.
    await page.goto('/exams');
    await expect(page).toHaveURL(`${E2E_BASE_URL}/study`);
    await expect(page.getByRole('heading', { name: '내 학습 공간', level: 1 })).toBeVisible();
  });

  test('a signed-out visitor is sent to sign-up and comes back to the certification page', async ({ browser }) => {
    const ctx = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: { cookies: [], origins: [] },
      extraHTTPHeaders: { 'x-forwarded-for': '10.0.8.31' },
    });
    try {
      const page = await ctx.newPage();
      await page.goto('/certs/adsp');
      await page.getByRole('link', { name: '회원가입하고 준비 시작' }).click();
      await expect(page).toHaveURL(/\/sign-up\?next=%2Fcerts%2Fadsp$/);
    } finally {
      await ctx.close();
    }
  });
});
