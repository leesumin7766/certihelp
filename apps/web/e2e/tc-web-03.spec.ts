import { expect, test } from '@playwright/test';
import { choiceByText, createExam, importQuestions, mcq } from './helpers';

test.describe('TC-WEB-03', () => {
  test('연습 모드: 틀린 보기를 고르면 오답과 정답, 해설이 즉시 표시된다', async ({ page, request }) => {
    const exam = await createExam(request);
    const question = '제3정규형(3NF)의 조건으로 옳은 것은?';
    await importQuestions(request, exam.id, [
      mcq('데이터베이스', question, ['1NF 설명', '2NF 설명', '3NF 설명', 'BCNF 설명'], 2, '이행적 함수 종속을 제거한 상태가 3NF이다.'),
    ]);

    await page.goto(`/exams/${exam.id}/solve?mode=practice`);
    await expect(page.getByTestId('question-text')).toHaveText(question);
    await expect(page.getByTestId('result-badge')).toHaveCount(0);

    await choiceByText(page, '2NF 설명').click();
    await page.getByTestId('check-answer').click();

    await expect(page.getByTestId('result-badge')).toHaveText('오답');
    await expect(page.getByTestId('correct-answer')).toContainText('3NF 설명');
    await expect(page.getByTestId('explanation')).toContainText('이행적 함수 종속을 제거한 상태가 3NF이다.');
    await expect(page.getByTestId('check-answer')).toHaveCount(0);
  });
});
