import { expect, test } from '@playwright/test';
import { createExam, importQuestions, mcq } from './helpers';

const Q = [
  { text: '첫 번째 문제: 원자값', choices: ['원자값', '중복값', '널값', '복합값'], answer: 0, explanation: '1NF는 모든 속성이 원자값을 가진다.' },
  { text: '두 번째 문제: 이행 종속', choices: ['부분 종속', '이행 종속', '완전 종속', '다치 종속'], answer: 1, explanation: '이행 종속을 제거하면 3NF가 된다.' },
];

test.describe('TC-WEB-05', () => {
  test('결과 페이지: 합격 기준에 따라 합격/불합격과 문항별 해설 표시', async ({ page, request }) => {
    const exam = await createExam(request, { passScore: 70 });
    await importQuestions(request, exam.id, Q.map((q) => mcq('데이터베이스', q.text, q.choices, q.answer, q.explanation)));

    // Attempt A: both correct (100 points, passes 70).
    const a = await (await request.post('/api/attempts', { data: { examId: exam.id, mode: 'mock' } })).json();
    const byText = (t: string) => Q.find((q) => q.text === t)!;
    for (const item of a.questions) {
      const spec = byText(item.question);
      await request.post(`/api/attempts/${a.attemptId}/answers`, { data: { questionId: item.id, selected: spec.answer } });
    }
    await request.post(`/api/attempts/${a.attemptId}/finish`);

    await page.goto(`/attempts/${a.attemptId}`);
    await expect(page.getByTestId('score')).toHaveText('100');
    await expect(page.getByTestId('pass-badge')).toHaveText('합격');
    await expect(page.getByTestId('explanation')).toHaveCount(2);
    // Items follow the attempt's (random) order, so look each one up by its question text.
    const itemFor = (text: string) => page.getByTestId('result-item').filter({ hasText: text });
    await expect(itemFor('첫 번째 문제').getByTestId('explanation')).toContainText('1NF는 모든 속성이 원자값');

    // Attempt B: one correct, one wrong (50 points, fails 70).
    const b = await (await request.post('/api/attempts', { data: { examId: exam.id, mode: 'mock' } })).json();
    for (const item of b.questions) {
      const spec = byText(item.question);
      // "첫 번째 문제" is answered correctly, "두 번째 문제" wrong (independent of the random order).
      const selected = spec.text.startsWith('첫 번째') ? spec.answer : (spec.answer + 1) % 4;
      await request.post(`/api/attempts/${b.attemptId}/answers`, { data: { questionId: item.id, selected } });
    }
    await request.post(`/api/attempts/${b.attemptId}/finish`);

    await page.goto(`/attempts/${b.attemptId}`);
    await expect(page.getByTestId('score')).toHaveText('50');
    await expect(page.getByTestId('pass-badge')).toHaveText('불합격');
    await expect(itemFor('첫 번째 문제').getByTestId('result-badge')).toHaveText('정답');
    await expect(itemFor('두 번째 문제').getByTestId('result-badge')).toHaveText('오답');
    await expect(itemFor('두 번째 문제').getByTestId('explanation')).toContainText('이행 종속을 제거하면 3NF');
  });
});
