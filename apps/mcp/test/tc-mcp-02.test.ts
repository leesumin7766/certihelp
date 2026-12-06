import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { connectInMemory, payload, type Harness } from './helpers';

describe('TC-MCP-02 create_exam then list_exams', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await connectInMemory();
  });
  afterEach(async () => {
    await h.close();
  });

  it('a created exam appears in list_exams', async () => {
    const created = await h.client.callTool({
      name: 'create_exam',
      arguments: {
        name: '정보처리기사 필기',
        subjects: ['데이터베이스', '운영체제'],
        time_limit_min: 150,
        pass_score: 60,
      },
    });
    expect(created.isError).toBeFalsy();
    const exam = payload(created).exam;
    expect(exam).toMatchObject({ name: '정보처리기사 필기', subjects: ['데이터베이스', '운영체제'], time_limit_min: 150, pass_score: 60 });

    const listed = payload(await h.client.callTool({ name: 'list_exams', arguments: {} }));
    expect(listed.count).toBe(1);
    expect(listed.exams.map((e: { id: number }) => e.id)).toEqual([exam.id]);
    expect(listed.exams[0].name).toBe('정보처리기사 필기');
  });
});
