import { expect, test } from '@playwright/test';

// Phone width: the bottom tab bar is always visible and each item navigates.
test.use({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: { 'x-forwarded-for': '10.0.9.2' } });

test.describe('TC-UI-02 mobile bottom tab bar', () => {
  test('the bottom bar shows 홈·일정·내 학습·안내·더보기 and navigates between them', async ({ page }) => {
    await page.goto('/');
    const bar = page.getByRole('navigation', { name: '하단 메뉴' });
    await expect(bar).toBeVisible();
    for (const label of ['홈', '일정', '내 학습', '안내', '더보기']) {
      await expect(bar.getByText(label, { exact: true })).toBeVisible();
    }
    // The desktop top navigation is hidden on phones.
    await expect(page.getByRole('navigation', { name: '주 메뉴' })).toBeHidden();

    await bar.getByRole('link', { name: '일정' }).click();
    await expect(page).toHaveURL(/\/schedules/);
    await expect(page.getByRole('heading', { name: '시험 일정', level: 1 })).toBeVisible();

    await page.getByRole('navigation', { name: '하단 메뉴' }).getByRole('link', { name: '안내' }).click();
    await expect(page).toHaveURL(/\/guide$/);
    await expect(page.getByRole('heading', { name: '사용 안내', level: 1 })).toBeVisible();
  });

  test('the bottom bar does not cover the last content (the page keeps bottom padding)', async ({ page }) => {
    await page.goto('/schedules?view=calendar');
    const bar = await page.getByRole('navigation', { name: '하단 메뉴' }).boundingBox();
    const footer = await page.getByText('일정은 공식 공고를 옮겨 적은 것이며').boundingBox();
    expect(bar && footer).toBeTruthy();
    // The disclaimer is scrolled into view above the bar, not under it.
    await page.getByText('일정은 공식 공고를 옮겨 적은 것이며').scrollIntoViewIfNeeded();
    const after = await page.getByText('일정은 공식 공고를 옮겨 적은 것이며').boundingBox();
    expect(after!.y + after!.height).toBeLessThanOrEqual(bar!.y + 1);
  });
});
