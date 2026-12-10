import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { expect, test } from '@playwright/test';
import { E2E_DB_URL, E2E_USER, MCP_ENTRY } from './paths';
import { createExam, lastMockRequest, mcq, saveApiKeyViaSettings, setMockReply } from './helpers';

const SUBJECT = '데이터베이스 구축';
const MATERIAL_TEXT =
  '정규화는 이상현상을 제거하기 위해 릴레이션을 분해하는 과정이다.\n\n제3정규형은 이행적 함수 종속을 제거한 상태이다.';

/** Adds a material through the real MCP server, the same way Claude does (add_material). */
async function addMaterialViaMcp(examId: number, title: string, content: string) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  env.CERTIHELP_DB_URL = E2E_DB_URL;
  env.CERTIHELP_USER_EMAIL = E2E_USER.email;
  const transport = new StdioClientTransport({ command: process.execPath, args: [MCP_ENTRY], env });
  const client = new Client({ name: 'certihelp-e2e', version: '0.0.0' });
  await client.connect(transport);
  try {
    const res = await client.callTool({ name: 'add_material', arguments: { exam_id: examId, title, content } });
    expect(res.isError).toBeFalsy();
  } finally {
    await client.close();
  }
}

test.describe('TC-BYOK-04', () => {
  test('참고 자료 사용: 과목명이 자료 본문에 없어도 자료 전문이 프롬프트에 들어간다', async ({ page, request }) => {
    const apiKey = `sk-ant-api03-e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const exam = await createExam(request, { subjects: [SUBJECT] });
    await addMaterialViaMcp(exam.id, '3장 정규화 노트', MATERIAL_TEXT);
    await setMockReply(request, {
      text: JSON.stringify([
        mcq(SUBJECT, '정규화의 목적은?', ['중복 제거', '속도 향상', '암호화', '백업'], 0, '이상 현상 제거'),
        mcq(SUBJECT, '3정규형의 조건은?', ['원자값', '부분 종속 제거', '이행적 종속 제거', '후보키'], 2, '이행적 함수 종속 제거'),
      ]),
    });

    await saveApiKeyViaSettings(page, apiKey);
    await page.goto(`/exams/${exam.id}`);
    await page.getByTestId('byok-subject').selectOption(SUBJECT);
    await page.getByTestId('byok-count').fill('2');
    await page.getByTestId('byok-use-materials').check();
    await page.getByTestId('byok-generate').click();

    await expect(page.getByTestId('byok-result')).toContainText('2개 생성·저장, 0개 거절');

    const received = await lastMockRequest(request);
    expect(received).not.toBeNull();
    const userMessage = received!.body.messages[0].content;
    // Full chunk text (not a 200-char snippet) with the material title is grounded into the prompt.
    expect(userMessage).toContain('[3장 정규화 노트]');
    expect(userMessage).toContain('제3정규형은 이행적 함수 종속을 제거한 상태이다.');
    expect(userMessage).toContain('정규화는 이상현상을 제거하기 위해 릴레이션을 분해하는 과정이다.');
    expect(received!.headers['x-api-key']).toBe(apiKey);
  });

  test('참고 자료 사용인데 시험에 자료가 없으면 400 안내', async ({ page, request }) => {
    const apiKey = `sk-ant-api03-e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const exam = await createExam(request, { subjects: [SUBJECT] });
    await setMockReply(request, { text: '[]' });

    await saveApiKeyViaSettings(page, apiKey);
    await page.goto(`/exams/${exam.id}`);
    await page.getByTestId('byok-use-materials').check();
    await page.getByTestId('byok-generate').click();

    await expect(page.getByTestId('byok-error')).toContainText('이 시험에 등록된 자료가 없습니다');
    // The upstream API was never called.
    expect(await lastMockRequest(request)).toBeNull();
  });
});
