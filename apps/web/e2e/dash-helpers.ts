import { expect, type Browser, type Page } from '@playwright/test';
import { E2E_ADMIN_STORAGE_STATE, E2E_BASE_URL } from './paths';

const SEOUL_MS = 9 * 60 * 60 * 1000;

/** Today in Seoul as YYYY-MM-DD, the same rule the app uses (todayInSeoul). */
export function seoulToday(): string {
  return new Date(Date.now() + SEOUL_MS).toISOString().slice(0, 10);
}

/** Seoul date `n` days from today (YYYY-MM-DD). */
export function seoulDay(n: number): string {
  return new Date(Date.parse(`${seoulToday()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

export interface SessionSpec {
  certName: string;
  /** The year field of the form. Defaults to this year (2026 in the E2E clock). */
  year?: number;
  round: number;
  regStart?: string | null;
  regEnd?: string | null;
  examStart: string;
  examEnd?: string | null;
  resultDate?: string | null;
  sourceUrl: string;
}

/**
 * Adds an exam session through the real admin form (/admin?tab=schedules) in a fresh admin browser context. Each spec
 * uses its own round number, so specs do not depend on each other's sessions.
 */
export async function addSessionAsAdmin(browser: Browser, spec: SessionSpec, forwardedFor: string): Promise<void> {
  const ctx = await browser.newContext({
    baseURL: E2E_BASE_URL,
    storageState: E2E_ADMIN_STORAGE_STATE,
    extraHTTPHeaders: { 'x-forwarded-for': forwardedFor },
  });
  try {
    const page = await ctx.newPage();
    await page.goto('/admin?tab=schedules');
    await page.getByRole('button', { name: '새 회차 추가' }).click();
    const form = page.getByRole('form', { name: '회차 정보' });
    await form.getByLabel('자격증').selectOption({ label: spec.certName });
    await form.getByLabel('연도').fill(String(spec.year ?? seoulToday().slice(0, 4)));
    await form.getByLabel('회차').fill(String(spec.round));
    if (spec.regStart) await form.getByLabel('접수 시작일').fill(spec.regStart);
    if (spec.regEnd) await form.getByLabel('접수 마감일').fill(spec.regEnd);
    await form.getByLabel('시험일 (필수)').fill(spec.examStart);
    if (spec.examEnd) await form.getByLabel('시험 종료일').fill(spec.examEnd);
    if (spec.resultDate) await form.getByLabel('합격 발표일').fill(spec.resultDate);
    await form.getByLabel(/출처 URL/).fill(spec.sourceUrl);
    await form.getByRole('button', { name: '저장' }).click();
    await expect(page.getByRole('status').filter({ hasText: '일정을 저장했습니다' })).toBeVisible();
    await expect(
      page.getByTestId('admin-session-row').filter({ hasText: `${spec.year ?? seoulToday().slice(0, 4)}년 ${spec.round}회` }),
    ).toBeVisible();
  } finally {
    await ctx.close();
  }
}

/** The dashboard card of a session (by its announcement link), inside the given section. */
export function sessionCard(page: Page, sourceUrl: string) {
  return page.locator('article').filter({ has: page.locator(`a[href="${sourceUrl}"]`) });
}
