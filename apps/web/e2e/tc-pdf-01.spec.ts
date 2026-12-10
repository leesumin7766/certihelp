import { expect, test } from '@playwright/test';
import { createExam, createSummary } from './helpers';

const TITLE = '정보처리기사 필기 요약';
const MARKDOWN = `# ${TITLE}

## 데이터베이스 정규화

- **1정규형**: 모든 속성은 원자값만 가진다.
- **2정규형**: 부분 함수 종속을 제거한다.
- **3정규형**: 이행적 함수 종속을 제거한다.

| 정규형 | 핵심 조건 |
| --- | --- |
| 1NF | 원자값 |
| 2NF | 부분 함수 종속 제거 |
| 3NF | 이행적 함수 종속 제거 |
`;

test.describe('TC-PDF-01', () => {
  test('요약본 페이지가 마크다운의 제목, 목록, 표를 렌더링한다', async ({ page, request }) => {
    const exam = await createExam(request, { subjects: ['데이터베이스'] });
    const summary = await createSummary(request, exam.id, { title: TITLE, markdown: MARKDOWN });

    await page.goto(`/exams/${exam.id}/summaries`);
    await expect(page.getByTestId('summary-item')).toHaveCount(1);
    await page.getByRole('link', { name: TITLE }).click();
    await expect(page).toHaveURL(`/exams/${exam.id}/summaries/${summary.id}`);

    const article = page.getByTestId('summary-article');
    await expect(article.locator('h1')).toHaveText(TITLE);
    await expect(article.locator('h2')).toHaveText('데이터베이스 정규화');
    await expect(article.locator('li')).toHaveCount(3);
    await expect(article.locator('li').first()).toContainText('모든 속성은 원자값만 가진다');
    await expect(article.locator('table')).toBeVisible();
    await expect(article.locator('table tbody tr')).toHaveCount(3);
    await expect(article.locator('table')).toContainText('이행적 함수 종속 제거');
    await expect(article.locator('strong').first()).toHaveText('1정규형');
  });

  test('다른 시험의 요약본 id로 접근하면 404', async ({ page, request }) => {
    const examA = await createExam(request);
    const examB = await createExam(request);
    const summary = await createSummary(request, examA.id, { title: TITLE, markdown: '# 다른 시험' });

    const res = await page.goto(`/exams/${examB.id}/summaries/${summary.id}`);
    expect(res?.status()).toBe(404);
  });
});
