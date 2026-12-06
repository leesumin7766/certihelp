import { expect, test } from '@playwright/test';
import { questionRowsForExam } from './db-inspect';
import { createExam, lastMockRequest, saveApiKeyViaSettings, setMockReply } from './helpers';

const valid = (question: string, answer: number | string) =>
  typeof answer === 'number'
    ? {
        subject: '데이터베이스',
        type: 'multiple_choice',
        question,
        choices: ['중복 허용', 'NULL 허용', '유일성과 최소성', '외래키'],
        answer,
        explanation: '기본키는 유일성과 최소성을 만족해야 한다.',
        difficulty: 'easy',
      }
    : { subject: '데이터베이스', type: 'short_answer', question, answer, explanation: '기본키(PK)', difficulty: 'easy' };

test.describe('TC-BYOK-03', () => {
  test('AI 응답(모의)의 JSON 펜스를 벗겨 검증하고, 유효 2개 저장, 무효 1개 거절', async ({ page, request }) => {
    const apiKey = `sk-ant-api03-e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const exam = await createExam(request, { subjects: ['데이터베이스'] });

    const invalid = {
      subject: '데이터베이스',
      type: 'multiple_choice',
      question: '보기가 하나뿐인 잘못된 문항',
      choices: ['하나뿐'],
      answer: 0,
    };
    const items = [valid('BYOK 테스트 1: 기본키의 조건은?', 2), valid('BYOK 테스트 2: 기본키를 줄여서 부르는 말은?', 'PK'), invalid];
    await setMockReply(request, { text: '```json\n' + JSON.stringify(items, null, 2) + '\n```' });

    await saveApiKeyViaSettings(page, apiKey, 'claude-sonnet-5-5');
    await page.goto(`/exams/${exam.id}`);
    await page.getByTestId('byok-count').fill('3');
    await page.getByTestId('byok-generate').click();

    const result = page.getByTestId('byok-result');
    await expect(result).toContainText('2개 생성·저장, 1개 거절');
    const rejected = page.getByTestId('byok-rejected');
    await expect(rejected).toContainText('index 2');
    await expect(rejected).toContainText('choices must have 2-6 items');

    // Saved questions show on the dashboard.
    await expect(page.getByTestId('question-count')).toHaveText('2');
    await page.locator('summary', { hasText: '펼쳐 보기' }).click();
    await expect(page.getByText('BYOK 테스트 1: 기본키의 조건은?')).toBeVisible();

    // Stored with created_by 'api'; the invalid item is not stored.
    const rows = questionRowsForExam(exam.id);
    expect(rows.map((r) => r.created_by)).toEqual(['api', 'api']);
    expect(rows.map((r) => r.question)).toEqual(['BYOK 테스트 1: 기본키의 조건은?', 'BYOK 테스트 2: 기본키를 줄여서 부르는 말은?']);

    // The upstream request carried the user's key, the API version header, and the chosen model.
    const received = await lastMockRequest(request);
    expect(received?.headers['x-api-key']).toBe(apiKey);
    expect(received?.headers['anthropic-version']).toBe('2023-06-01');
    expect(received?.body.model).toBe('claude-sonnet-5-5');
    expect(received?.body.max_tokens).toBe(8000);
  });
});
