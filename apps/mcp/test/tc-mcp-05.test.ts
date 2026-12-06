import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { connectInMemory, type Harness } from './helpers';

const MSG = '시험을 찾을 수 없습니다 (exam_id=999). list_exams로 확인하세요.';

describe('TC-MCP-05 unknown exam_id returns isError with guidance', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await connectInMemory();
  });
  afterEach(async () => {
    await h.close();
  });

  const calls: { name: string; arguments: Record<string, unknown> }[] = [
    { name: 'add_material', arguments: { exam_id: 999, title: 't', content: 'c' } },
    { name: 'search_materials', arguments: { exam_id: 999, query: '정규화' } },
    { name: 'save_questions', arguments: { exam_id: 999, questions: [{}] } },
    { name: 'list_questions', arguments: { exam_id: 999 } },
    { name: 'get_stats', arguments: { exam_id: 999 } },
    { name: 'get_wrong_answers', arguments: { exam_id: 999 } },
    { name: 'save_summary', arguments: { exam_id: 999, title: 't', markdown: '# m' } },
  ];

  for (const call of calls) {
    it(`${call.name} → isError true with Korean guidance`, async () => {
      const res = await h.client.callTool(call);
      expect(res.isError).toBe(true);
      const text = (res.content as { text: string }[])[0].text;
      expect(text).toBe(MSG);
    });
  }
});
