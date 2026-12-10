import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getSummary, listSummaries, type Db } from '@certihelp/core';
import { connectInMemory, payload, type Harness } from './helpers';

let uid = '';

describe('TC-MCP-07 save_summary then read from core', () => {
  let h: Harness;
  let db: Db;
  let examId: number;
  beforeEach(async () => {
    h = await connectInMemory();
    db = h.db;
    uid = h.userId;
    examId = payload(await h.client.callTool({ name: 'create_exam', arguments: { name: '시험' } })).exam.id;
  });
  afterEach(async () => {
    await h.close();
  });

  it('a summary saved through the tool can be read back via core', async () => {
    const markdown = '# 정규화\n\n## 핵심\n- 1NF\n- 2NF\n\n| 형식 | 조건 |\n|---|---|\n| 1NF | 원자값 |';
    const res = await h.client.callTool({
      name: 'save_summary',
      arguments: { exam_id: examId, title: '정규화 요약', markdown },
    });
    expect(res.isError).toBeFalsy();
    const id = payload(res).summary.id as number;

    const got = await getSummary(db, uid, id);
    expect(got).not.toBeNull();
    expect(got!.examId).toBe(examId);
    expect(got!.title).toBe('정규화 요약');
    expect(got!.markdown).toBe(markdown);

    const list = await listSummaries(db, uid, examId);
    expect(list.map((s) => s.id)).toEqual([id]);
  });
});
