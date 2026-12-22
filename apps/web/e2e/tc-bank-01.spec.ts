import { expect, test } from '@playwright/test';
import { E2E_ADMIN_STORAGE_STATE, E2E_BASE_URL } from './paths';
import { BANK_TAG, CERT_SLUG, adminApi, fixtureRows, certIdBySlug, hideFixtures } from './bank-helpers';
import { seoulDay } from './dash-helpers';

test.describe('TC-BANK-01 admin imports a default set; a goal user sees and practises the published part', () => {
  test.describe.configure({ mode: 'serial' });
  test.afterAll(async () => {
    // Later specs must not see the shared bank.
    await hideFixtures('10.0.7.99');
  });

  test('draft questions are invisible to users; publishing five makes them available at once', async ({ browser, request, page }) => {
    // 1. The admin imports the fixture set through the 문제은행 tab (drafts).
    const adminCtx = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: E2E_ADMIN_STORAGE_STATE,
      extraHTTPHeaders: { 'x-forwarded-for': '10.0.7.1' },
    });
    const admin = await adminCtx.newPage();
    await admin.goto(`/admin?tab=bank&cert=${await certIdBySlug(CERT_SLUG)}`);
    const seed = admin.getByTestId('seed-set').filter({ hasText: 'E2E 테스트 세트' });
    await expect(seed).toBeVisible();
    await seed.getByTestId('seed-import').click();
    await expect(admin.getByRole('status').filter({ hasText: '5개를 초안으로 가져왔습니다' })).toBeVisible();
    await expect(admin.getByTestId('bank-count-draft')).not.toHaveText('0');

    // 2. A user registers the 정보처리기사 goal: the study space is linked, but the drafts are not visible.
    const goal = await request.post('/api/goals', {
      data: { certSlug: CERT_SLUG, targetDate: seoulDay(120), createStudySpace: true },
    });
    expect(goal.status(), await goal.text()).toBe(201);
    const { examId } = (await goal.json()) as { examId: number };
    await page.goto(`/exams/${examId}`);
    await expect(page.getByTestId('question-count')).toHaveText('0');
    await expect(page.getByTestId('empty-bank')).toContainText('이 자격증의 공용 문제를 준비 중입니다');
    // The advanced section opens by itself when the bank is empty.
    await expect(page.getByTestId('advanced-section')).toHaveAttribute('open', '');

    // 3. The admin publishes the five (multi-select + 공개).
    const rows = admin.getByTestId('bank-row').filter({ hasText: BANK_TAG });
    await expect(rows).toHaveCount(5);
    for (let i = 0; i < 5; i++) await rows.nth(i).getByRole('checkbox').check();
    await admin.getByTestId('bank-publish').click();
    await expect(admin.getByTestId('bank-message')).toContainText('5개 문제를 "공개" 상태로 바꿨습니다');
    // Publishing records the reviewer and the time.
    await expect(rows.first().getByTestId('bank-reviewed')).toBeVisible();
    await adminCtx.close();

    // 4. The user's study space now shows the five, split by source, and practice starts at once.
    await page.goto(`/exams/${examId}`);
    await expect(page.getByTestId('question-count')).toHaveText('5');
    await expect(page.getByTestId('bank-shared-count')).toHaveText('5');
    await expect(page.getByTestId('bank-personal-count')).toHaveText('0');
    await expect(page.getByTestId('empty-bank')).toHaveCount(0);
    await page.getByTestId('practice-start').click();
    await expect(page).toHaveURL(/\/solve\?mode=practice$/);
    await expect(page.getByTestId('question-text')).toContainText(BANK_TAG);
    await expect(page.getByTestId('progress')).toHaveText(/1 \/ 5/);
  });
});
