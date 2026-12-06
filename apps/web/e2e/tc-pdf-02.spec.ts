import { expect, test } from '@playwright/test';
import { createExam, createSummary } from './helpers';

const TITLE = '인쇄 테스트 요약';
const MARKDOWN = `# 인쇄 테스트 요약

## 운영체제 스케줄링

- 선점 스케줄링: 실행 중인 프로세스를 강제로 빼앗는다.
- 비선점 스케줄링: 프로세스가 끝나거나 대기할 때까지 유지한다.

| 기법 | 특징 |
| --- | --- |
| RR | 시간 할당량 기반 |
`;

test.describe('TC-PDF-02', () => {
  test('인쇄 미디어에서는 UI가 숨겨지고 한글 본문이 PDF로 생성된다', async ({ page, request }) => {
    const exam = await createExam(request, { subjects: ['운영체제'] });
    const summary = await createSummary(request, exam.id, { title: TITLE, markdown: MARKDOWN });
    await page.goto(`/exams/${exam.id}/summaries/${summary.id}`);

    // Screen media: the navigation and the PDF button are visible.
    await expect(page.getByRole('navigation', { name: '주 메뉴' })).toBeVisible();
    await expect(page.getByTestId('pdf-download')).toBeVisible();

    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('navigation', { name: '주 메뉴' })).toBeHidden();
    await expect(page.getByTestId('pdf-download')).toBeHidden();
    await expect(page.getByRole('link', { name: exam.name })).toBeHidden();

    // Korean text is rendered with a Korean-capable font stack.
    const article = page.getByTestId('summary-article');
    const fontFamily = await article.evaluate((el) => getComputedStyle(el).fontFamily);
    expect(fontFamily).toMatch(/Pretendard|Noto Sans KR|Malgun Gothic|Apple SD Gothic Neo/);

    // The rendered text is the Korean source text (no mojibake or dropped characters).
    await expect(article.locator('h1')).toHaveText(TITLE);
    await expect(article.locator('h2')).toHaveText('운영체제 스케줄링');
    await expect(article.locator('li').first()).toHaveText('선점 스케줄링: 실행 중인 프로세스를 강제로 빼앗는다.');
    await expect(article.locator('table td').first()).toHaveText('RR');

    const pdf = await page.pdf({ format: 'A4', printBackground: true });
    expect(pdf.length).toBeGreaterThan(1000);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });
});
