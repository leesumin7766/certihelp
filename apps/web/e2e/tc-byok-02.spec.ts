import { expect, test } from '@playwright/test';
import { findInDatabase } from './db-inspect';
import { createExam, lastMockRequest, saveApiKeyViaSettings, setMockReply } from './helpers';

test.describe('TC-BYOK-02', () => {
  test('키는 localStorage에만 있고 URL, 요청 본문, DB 어디에도 저장되지 않는다', async ({ page, request }) => {
    const apiKey = `sk-ant-api03-e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const exam = await createExam(request, { subjects: ['데이터베이스'] });
    const question = {
      subject: '데이터베이스',
      type: 'multiple_choice',
      question: 'BYOK 보안 테스트: 외래키의 역할은?',
      choices: ['테이블 간 참조 무결성 유지', '중복 제거', '인덱스 생성', '정렬'],
      answer: 0,
      explanation: '외래키는 참조 무결성을 보장한다.',
      difficulty: 'easy',
    };
    await setMockReply(request, { text: JSON.stringify([question]) });

    // Save through the settings form; the key must land in localStorage only.
    await saveApiKeyViaSettings(page, apiKey);
    const stored = await page.evaluate(() => window.localStorage.getItem('certihelp.apiKey'));
    expect(stored).toBe(apiKey);
    await expect(page.getByTestId('api-key-input')).toHaveValue('');

    // Generate with the key. Record every request the browser sends so the key can be checked in each.
    const sent: string[] = [];
    page.on('request', (req) => sent.push(`${req.url()}\n${req.postData() ?? ''}`));
    await page.goto(`/exams/${exam.id}`);
    await expect(page.getByTestId('byok-panel')).toBeVisible();
    await page.getByTestId('byok-generate').click();
    await expect(page.getByTestId('byok-result')).toContainText('1개 생성·저장, 0개 거절');

    // The mock received the user's key in the header (the only place it is sent).
    const received = await lastMockRequest(request);
    expect(received?.headers['x-api-key']).toBe(apiKey);

    // Not in the page URL, not in any browser request URL or body.
    expect(page.url()).not.toContain(apiKey);
    for (const entry of sent) expect(entry).not.toContain(apiKey);

    // Not stored anywhere in the database: every table's rows and the raw db/WAL bytes.
    expect(await findInDatabase(apiKey)).toEqual([]);
    expect(await findInDatabase('certihelp.apiKey')).toEqual([]);
  });
});
