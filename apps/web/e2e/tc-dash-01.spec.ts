import { expect, test } from '@playwright/test';
import { E2E_BASE_URL } from './paths';

// The dashboard is public: a signed-out visitor sees the schedule sections, how-to steps and a sign-up call to action.
test.use({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-forwarded-for': '10.0.8.1' } });

test.describe('TC-DASH-01 signed-out dashboard', () => {
  test('/ shows the schedule sections, the three steps and sign-up, without redirecting to sign-in', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(`${E2E_BASE_URL}/`);

    await expect(page.getByRole('heading', { name: '지금 접수 중인 시험' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '곧 접수 시작하는 시험' })).toBeVisible();
    // Empty states say what happens next, or the cards are shown; never a blank section.
    const openSection = page.locator('section').filter({ has: page.getByRole('heading', { name: '지금 접수 중인 시험' }) });
    await expect(openSection).toContainText(/이 시험 준비하기|공식 공고가 확인되면 일정이 등록됩니다/);

    const howto = page.locator('section').filter({ has: page.getByRole('heading', { name: '이렇게 사용하세요' }) });
    await expect(howto.getByRole('listitem')).toHaveCount(3);
    await expect(howto).toContainText('시험 고르기');
    await expect(howto).toContainText('문제 만들기');
    await expect(howto).toContainText('풀고 복습하기');

    // Personal sections explain themselves instead of showing data.
    await expect(page.getByText('목표 시험을 등록하면 D-day와 학습 계획을 보여드려요.')).toBeVisible();
    await expect(page.getByText('위 그래프는 예시입니다.')).toBeVisible();

    await expect(page.getByRole('link', { name: '회원가입', exact: true }).first()).toHaveAttribute('href', '/sign-up');
    await expect(page.getByRole('link', { name: '로그인', exact: true })).toBeVisible();
    await expect(page.getByText('일정은 공식 공고를 옮겨 적은 것이며')).toBeVisible();
  });

  test('the schedule, certification and guide pages are public too', async ({ page }) => {
    await page.goto('/schedules');
    await expect(page.getByRole('heading', { name: '시험 일정', level: 1 })).toBeVisible();
    await expect(page).toHaveURL(`${E2E_BASE_URL}/schedules`);

    await page.goto('/certs/sqld');
    await expect(page.getByRole('heading', { name: 'SQLD (SQL 개발자)', level: 1 })).toBeVisible();
    await expect(page.getByText('과목 평균 60점 이상, 과목당 40점 이상')).toBeVisible();
    await expect(page.getByRole('link', { name: '회원가입하고 준비 시작' })).toHaveAttribute(
      'href',
      '/sign-up?next=%2Fcerts%2Fsqld',
    );

    await page.goto('/guide');
    await expect(page.getByRole('heading', { name: '사용 안내', level: 1 })).toBeVisible();
    await expect(page.getByText(`${E2E_BASE_URL}/api/mcp`)).toBeVisible();
  });
});
