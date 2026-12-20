import { expect, test } from '@playwright/test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { E2E_BASE_URL } from './paths';
import { MCP_URL, sharedAccessToken } from './remote-mcp';
import { uniq } from './helpers';

function textPayload<T>(result: unknown): T {
  const first = (result as { content: { type: string; text?: string }[] }).content[0];
  return JSON.parse(first.text ?? 'null') as T;
}

// Writes through the remote endpoint land in the same database as the web app: the dashboard shows them.
test.describe('TC-REMOTE-03', () => {
  test('create_exam and save_questions over the remote endpoint appear in the web dashboard', async ({ browser, page, request }) => {
    const tokens = await sharedAccessToken(browser);
    const client = new Client({ name: 'certihelp-e2e', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(MCP_URL), {
        requestInit: { headers: { Authorization: `Bearer ${tokens.access_token}` } },
      }),
    );
    const examName = uniq('원격 생성 시험');
    let examId = 0;
    try {
      const created = await client.callTool({
        name: 'create_exam',
        arguments: { name: examName, subjects: ['데이터베이스'], time_limit_min: 30, pass_score: 60 },
      });
      expect(created.isError).not.toBe(true);
      examId = textPayload<{ exam: { id: number } }>(created).exam.id;

      const questionText = uniq('원격 저장 문항');
      const saved = await client.callTool({
        name: 'save_questions',
        arguments: {
          exam_id: examId,
          questions: [
            {
              subject: '데이터베이스',
              type: 'multiple_choice',
              question: questionText,
              choices: ['가', '나', '다'],
              answer: 1,
              explanation: '나가 정답입니다.',
              difficulty: 'easy',
            },
          ],
        },
      });
      expect(saved.isError).not.toBe(true);
      expect(textPayload<{ saved: number; rejected: unknown[] }>(saved)).toMatchObject({ saved: 1, rejected: [] });
    } finally {
      await client.close();
    }

    // The E2E user's browser session (default storage state) sees the exam and its question.
    await page.goto('/study');
    await expect(page.getByTestId('exam-card').filter({ hasText: examName })).toBeVisible();
    await page.goto(`${E2E_BASE_URL}/exams/${examId}`);
    await expect(page.getByTestId('question-count')).toHaveText('1');
    await expect(page.getByTestId('subject-row').filter({ hasText: '데이터베이스' }).getByTestId('subject-question-count')).toHaveText('1');
  });
});
