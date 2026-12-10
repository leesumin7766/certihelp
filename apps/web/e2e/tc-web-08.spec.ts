import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { expect, test } from '@playwright/test';
import { E2E_DB_URL, E2E_USER, MCP_ENTRY } from './paths';
import { createExam } from './helpers';

test.describe('TC-WEB-08', () => {
  test('MCP 서버가 같은 DB에 저장한 문제가 웹에 표시된다', async ({ page, request }) => {
    const exam = await createExam(request, { subjects: ['데이터베이스'] });
    const question = 'MCP로 저장된 문제: 기본키의 조건은?';

    // Start the real MCP stdio server against the same database file the web app reads.
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
    env.CERTIHELP_DB_URL = E2E_DB_URL;
    // The MCP server works for this account only, so the exam created above (by the E2E user) is visible to it.
    env.CERTIHELP_USER_EMAIL = E2E_USER.email;
    const transport = new StdioClientTransport({ command: process.execPath, args: [MCP_ENTRY], env });
    const client = new Client({ name: 'certihelp-e2e', version: '0.0.0' });
    await client.connect(transport);
    try {
      const res = await client.callTool({
        name: 'save_questions',
        arguments: {
          exam_id: exam.id,
          questions: [
            {
              subject: '데이터베이스',
              type: 'multiple_choice',
              question,
              choices: ['중복 허용', 'NULL 허용', '유일성과 최소성', '외래키'],
              answer: 2,
              explanation: '기본키는 유일성과 최소성을 만족해야 한다.',
              difficulty: 'easy',
            },
          ],
        },
      });
      expect(res.isError).toBeFalsy();
    } finally {
      await client.close();
    }

    await page.goto(`/exams/${exam.id}`);
    await expect(page.getByTestId('question-count')).toHaveText('1');
    // The question list preview is collapsed by default.
    await page.locator('summary', { hasText: '펼쳐 보기' }).click();
    await expect(page.getByText(question)).toBeVisible();

    await page.goto(`/exams/${exam.id}/solve?mode=practice`);
    await expect(page.getByTestId('question-text')).toHaveText(question);
  });
});
