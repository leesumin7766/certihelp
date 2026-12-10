import { expect, test } from '@playwright/test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createExam, uniq } from './helpers';
import { createForeignExam, MCP_URL, obtainAccessToken } from './remote-mcp';

function textPayload<T>(result: unknown): T {
  const first = (result as { content: { type: string; text?: string }[] }).content[0];
  return JSON.parse(first.text ?? 'null') as T;
}

// The full connector flow, as claude.ai runs it: register, sign in, consent, token, then MCP calls with the token.
test.describe('TC-REMOTE-02', () => {
  test('OAuth flow yields a token that lists the 9 tools and lists only the signed-in user exams', async ({ browser, request }) => {
    const mine = await createExam(request, { name: uniq('원격 내 시험') });
    const otherExamName = uniq('원격 다른 사용자 시험');
    await createForeignExam(otherExamName);

    // The flow itself: register, sign in (signed-out browser), consent, token.
    const tokens = await obtainAccessToken(browser);
    expect(tokens.access_token).toBeTruthy();
    expect(tokens.refresh_token, 'offline_access gives a refresh token').toBeTruthy();

    const client = new Client({ name: 'certihelp-e2e', version: '0.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
      requestInit: { headers: { Authorization: `Bearer ${tokens.access_token}` } },
    });
    await client.connect(transport);
    try {
      const tools = await client.listTools();
      expect(tools.tools).toHaveLength(9);

      const prompts = await client.listPrompts();
      expect(prompts.prompts.map((p) => p.name).sort()).toEqual(['generate_questions', 'make_summary']);

      const list = await client.callTool({ name: 'list_exams', arguments: {} });
      expect(list.isError).not.toBe(true);
      const names = textPayload<{ exams: { name: string }[] }>(list).exams.map((e) => e.name);
      expect(names).toContain(mine.name);
      expect(names).not.toContain(otherExamName);
    } finally {
      await client.close();
    }
  });
});
