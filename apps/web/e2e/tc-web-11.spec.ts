import { expect, test } from '@playwright/test';
import { createExam, mcq } from './helpers';

test.describe('TC-WEB-11', () => {
  test('JSON 가져오기 거절 사유는 필드명과 함께 한국어로 표시된다', async ({ page, request }) => {
    const exam = await createExam(request, { subjects: ['데이터베이스'] });
    const payload = [
      mcq('데이터베이스', '정답 번호가 보기 범위를 벗어난 문항', ['가', '나', '다', '라'], 7),
      { subject: '데이터베이스', type: 'short_answer', question: '', answer: '답' },
    ];

    await page.goto(`/exams/${exam.id}`);
    await page.getByTestId('import-textarea').fill(JSON.stringify(payload));
    await page.getByTestId('import-submit').click();

    await expect(page.getByTestId('import-result')).toContainText('0개 저장');
    await expect(page.getByTestId('import-result')).toContainText('2개 거절');

    const rejected = page.getByTestId('import-rejected');
    await expect(rejected).toHaveCount(2);
    await expect(rejected.nth(0)).toContainText('answer: 정답 번호(7)가 보기 범위(0-3)를 벗어났습니다');
    await expect(rejected.nth(1)).toContainText('question: 문제 내용이 비어 있습니다');
    await expect(page.getByTestId('import-result')).not.toContainText('out of range');
    await expect(page.getByTestId('import-result')).not.toContainText('must');
  });
});
