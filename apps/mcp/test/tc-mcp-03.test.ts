import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { connectInMemory, payload, type Harness } from './helpers';

const NORMAL_TEXT = `정규화는 데이터 중복과 이상 현상을 줄이기 위해 테이블을 분해하는 과정이다.

제1정규형은 모든 속성이 원자값을 가져야 한다. 제2정규형은 부분 함수 종속을 제거한다.`;

describe('TC-MCP-03 add_material then search_materials', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await connectInMemory();
  });
  afterEach(async () => {
    await h.close();
  });

  it('material added with add_material is found by search_materials', async () => {
    const exam = payload(
      await h.client.callTool({ name: 'create_exam', arguments: { name: '시험A' } }),
    ).exam;

    const added = await h.client.callTool({
      name: 'add_material',
      arguments: { exam_id: exam.id, title: '3장 정규화', content: NORMAL_TEXT },
    });
    expect(added.isError).toBeFalsy();
    expect(payload(added).chunks).toBeGreaterThan(0);

    const found = payload(
      await h.client.callTool({ name: 'search_materials', arguments: { exam_id: exam.id, query: '정규화' } }),
    );
    expect(found.count).toBeGreaterThan(0);
    expect(found.results[0].title).toBe('3장 정규화');
    expect(found.results[0].snippet).toContain('정규화');
  });

  it('search does not return materials from another exam', async () => {
    const a = payload(await h.client.callTool({ name: 'create_exam', arguments: { name: 'A' } })).exam;
    const b = payload(await h.client.callTool({ name: 'create_exam', arguments: { name: 'B' } })).exam;
    await h.client.callTool({
      name: 'add_material',
      arguments: { exam_id: a.id, title: '자료A', content: NORMAL_TEXT },
    });
    const found = payload(
      await h.client.callTool({ name: 'search_materials', arguments: { exam_id: b.id, query: '정규화' } }),
    );
    expect(found.count).toBe(0);
    expect(found.message).toBeTruthy();
  });
});
