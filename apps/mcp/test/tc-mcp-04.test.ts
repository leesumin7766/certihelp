import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { connectInMemory, payload, type Harness } from './helpers';

const validMc = {
  subject: '데이터베이스',
  type: 'multiple_choice',
  question: '제1정규형의 조건으로 옳은 것은?',
  choices: ['부분 함수 종속 제거', '원자값만 가짐', '이행 함수 종속 제거'],
  answer: 1,
  explanation: '1NF는 모든 속성이 원자값이어야 한다.',
  difficulty: 'easy',
};
const validShort = {
  subject: '운영체제',
  type: 'short_answer',
  question: '교착상태의 필요조건 4가지를 무엇이라 하는가?',
  answer: '코프만 조건',
  explanation: '상호 배제, 점유 대기, 비선점, 환형 대기.',
};
// invalid: only one choice, and answer out of range
const invalidMc = {
  subject: '데이터베이스',
  type: 'multiple_choice',
  question: '잘못된 문항',
  choices: ['하나뿐'],
  answer: 3,
};

describe('TC-MCP-04 save_questions with valid and invalid items', () => {
  let h: Harness;
  let examId: number;
  beforeEach(async () => {
    h = await connectInMemory();
    examId = payload(await h.client.callTool({ name: 'create_exam', arguments: { name: '시험' } })).exam.id;
  });
  afterEach(async () => {
    await h.close();
  });

  it('saves 2 valid items, rejects 1 with a reason, and is not an error result', async () => {
    const res = await h.client.callTool({
      name: 'save_questions',
      arguments: { exam_id: examId, questions: [validMc, invalidMc, validShort] },
    });
    expect(res.isError).toBeFalsy();

    const body = payload(res);
    expect(body.saved).toBe(2);
    expect(body.saved_ids).toHaveLength(2);
    expect(body.rejected).toHaveLength(1);
    expect(body.rejected[0].index).toBe(1);
    expect(typeof body.rejected[0].error).toBe('string');
    expect(body.rejected[0].error.length).toBeGreaterThan(0);
    expect(body.rejected[0].error).toMatch(/choices/);
    expect(body.total_questions_in_exam).toBe(2);
    expect(body.message).toMatch(/거절/);
  });

  it('rejects non-conforming items per item instead of failing the whole call', async () => {
    const res = await h.client.callTool({
      name: 'save_questions',
      arguments: { exam_id: examId, questions: [{ subject: '' }, 'not-an-object'] },
    });
    expect(res.isError).toBeFalsy();
    const body = payload(res);
    expect(body.saved).toBe(0);
    expect(body.rejected.map((r: { index: number }) => r.index)).toEqual([0, 1]);
  });
});
