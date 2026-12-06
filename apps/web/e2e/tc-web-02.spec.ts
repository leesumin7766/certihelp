import { expect, test } from '@playwright/test';
import { createExam, mcq } from './helpers';

test.describe('TC-WEB-02', () => {
  test('JSON 가져오기: 유효 3개 저장, 잘못된 1개는 사유와 함께 거절', async ({ page, request }) => {
    const exam = await createExam(request, { subjects: ['데이터베이스', '운영체제'] });
    const payload = [
      mcq('데이터베이스', '3NF 조건은?', ['원자값만 가진다', '부분 함수 종속이 없다', '이행적 함수 종속이 없다', '후보키가 없다'], 2),
      { subject: '데이터베이스', type: 'multiple_choice', question: '보기가 하나뿐인 잘못된 문항', choices: ['하나'], answer: 0 },
      mcq('운영체제', '페이지 교체 알고리즘은?', ['FIFO', 'LRU', 'SJF', 'RR'], 1),
      { subject: '운영체제', type: 'short_answer', question: '프로세스 상태 중 입출력 대기 상태는?', answer: '대기 상태', explanation: '입출력 완료를 기다리는 상태' },
    ];

    await page.goto(`/exams/${exam.id}`);
    await expect(page.getByTestId('question-count')).toHaveText('0');

    await page.getByTestId('import-textarea').fill('[{"subject": ');
    await page.getByTestId('import-submit').click();
    await expect(page.getByTestId('import-error')).toContainText('JSON 형식이 올바르지 않습니다');

    await page.getByTestId('import-textarea').fill(JSON.stringify(payload));
    await page.getByTestId('import-submit').click();

    const result = page.getByTestId('import-result');
    await expect(result).toContainText('3개 저장');
    await expect(result).toContainText('1개 거절');
    const rejected = page.getByTestId('import-rejected');
    await expect(rejected).toHaveCount(1);
    await expect(rejected).toContainText('index 1');
    await expect(rejected).toContainText('choices must have 2-6 items');

    await expect(page.getByTestId('question-count')).toHaveText('3');
    await expect(page.getByTestId('subject-row')).toHaveCount(2);
  });
});
