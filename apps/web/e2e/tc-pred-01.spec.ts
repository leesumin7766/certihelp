import { expect, test } from '@playwright/test';
import { addSessionAsAdmin } from './dash-helpers';

// The E2E clock is 2026-12-22. A 2026 round seeded here (정보처리기사 61회, exam 2026-02-14) has no 2027 round yet, so
// the 2027 round is predicted 52 weeks on: exam 2027-02-13, registration 2027-01-04 ~ 2027-01-19.
const CERT = '정보처리기사';
const ROUND = 61;

test.describe('TC-PRED-01 predicted round from last year', () => {
  test('with only last year seeded, the next round shows as 예상 on the schedule, the calendar and the certification page', async ({ page, browser }) => {
    await addSessionAsAdmin(
      browser,
      {
        certName: CERT,
        round: ROUND,
        regStart: '2026-01-05',
        regEnd: '2026-01-20',
        examStart: '2026-02-14',
        resultDate: '2026-03-06',
        sourceUrl: 'https://www.dataq.or.kr/e2e/pred-01',
      },
      '10.0.9.41',
    );

    // /schedules list: a predicted row with the 예상 badge, dashed style and the basis line.
    await page.goto('/schedules?view=list&cert=info-processing-engineer');
    const row = page.locator('[data-testid="schedule-row"][data-predicted="true"]').filter({ hasText: '2027년 61회' });
    await expect(row).toBeVisible();
    await expect(row.getByTestId('predicted-badge')).toHaveText('예상');
    await expect(row).toHaveClass(/border-dashed/);
    await expect(row).toContainText('2027.02.13');
    await expect(row).toContainText('작년 61회 일정 기준 · 공식 공고 전');
    await expect(row.getByRole('link', { name: '이 회차로 준비하기' })).toBeVisible();
    await expect(page.getByText('예상 일정은 작년 일정을 기준으로 계산한 것이며 실제와 다를 수 있습니다.')).toBeVisible();

    // The month calendar of January 2027: the predicted registration bar is hatched (data-predicted) and labelled.
    await page.goto('/schedules?view=calendar&month=2027-01');
    // A registration that spans weeks is drawn once per week row, so the bars are matched by their title.
    const bars = page.locator('[data-testid="cal-reg-bar"][data-predicted="true"][data-from="2027-01-04"]');
    await expect(bars.first()).toBeAttached();
    await expect(bars.first()).toHaveAttribute('title', /예상 정보처리기사 접수 2027\.01\.04 ~ 2027\.01\.19/);
    await expect(page.getByTestId('legend-predicted')).toContainText('예상 일정');

    // The home calendar: the exam day of the predicted round shows it in the day agenda, with the 예상 badge.
    await page.goto('/?month=2027-02&day=2027-02-13');
    const agenda = page.getByTestId('cal-agenda');
    await expect(agenda).toContainText('정보처리기사');
    await expect(agenda).toContainText('예상');

    // The certification page offers the predicted round in the prepare form.
    await page.goto('/certs/info-processing-engineer');
    await expect(page.getByLabel(/2027년 61회 · 예상 시험일 2027\.02\.13/)).toBeVisible();
  });
});
