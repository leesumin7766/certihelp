import { expect, test } from '@playwright/test';
import { E2E_BASE_URL } from './paths';

// The dashboard is public: a signed-out visitor sees the schedule sections, how-to steps and a sign-up call to action.
test.use({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-forwarded-for': '10.0.8.1' } });

test.describe('TC-DASH-01 signed-out dashboard', () => {
  test('/ shows the schedule sections, the three steps and sign-up, without redirecting to sign-in', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(`${E2E_BASE_URL}/`);

    // The today strip shows the next open registration (or says there is none) and the sign-up card.
    const strip = page.getByTestId('today-strip');
    await expect(strip).toBeVisible();
    await expect(strip.getByTestId('strip-open')).toContainText(/이 시험 준비하기|현재 접수 중인 시험이 없습니다/);
    await expect(strip).toContainText('회원가입하면 목표 시험과 D-day를 저장할 수 있어요');

    // The month calendar and the agenda are there for everyone.
    await expect(page.getByRole('heading', { name: '이번 달 일정' })).toBeVisible();
    await expect(page.getByTestId('month-calendar')).toBeVisible();
    await expect(page.getByRole('heading', { name: '다가오는 일정' })).toBeVisible();

    // Personal sections explain themselves instead of showing data.
    await expect(page.getByRole('heading', { name: '내 학습' })).toBeVisible();
    await expect(page.getByText('위 그래프는 예시입니다.')).toBeVisible();

    await expect(page.getByRole('link', { name: '회원가입', exact: true }).first()).toHaveAttribute('href', '/sign-up');
    await expect(page.getByRole('link', { name: '로그인', exact: true }).first()).toBeVisible();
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
