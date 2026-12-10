import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestUser } from '@certihelp/core/testing';
import type { Db } from '@certihelp/core';
import { connectInMemory, createTestDb, type Harness, payload } from './helpers';

const MCQ = {
  subject: '데이터베이스',
  type: 'multiple_choice',
  question: '기본키의 조건은?',
  choices: ['중복 허용', 'NULL 허용', '유일성과 최소성', '외래키'],
  answer: 2,
  explanation: '기본키는 유일성과 최소성을 만족합니다.',
};

describe('TC-MCP-09 each server only sees its own user data', () => {
  let db: Db;
  let alice: Harness;
  let bob: Harness;

  beforeEach(async () => {
    db = await createTestDb();
    const aliceId = await createTestUser(db, 'alice@test.dev', 'Alice');
    const bobId = await createTestUser(db, 'bob@test.dev', 'Bob');
    alice = await connectInMemory({ db, userId: aliceId });
    bob = await connectInMemory({ db, userId: bobId });
  });

  afterEach(async () => {
    await alice.close();
    await bob.close();
    db.close();
  });

  it("list_exams and writes to another user's exam are rejected as not found", async () => {
    const created = payload(
      await alice.client.callTool({ name: 'create_exam', arguments: { name: '앨리스 시험' } }),
    );
    const examId: number = created.exam.id;
    expect(payload((await alice.client.callTool({ name: 'list_exams', arguments: {} }))).count).toBe(1);

    // Bob sees nothing of Alice's exam.
    expect(payload((await bob.client.callTool({ name: 'list_exams', arguments: {} }))).count).toBe(0);

    const notFound = `시험을 찾을 수 없습니다 (exam_id=${examId}). list_exams로 확인하세요.`;
    const saved = await bob.client.callTool({
      name: 'save_questions',
      arguments: { exam_id: examId, questions: [MCQ] },
    });
    expect(saved.isError).toBe(true);
    expect((saved.content as { text: string }[])[0].text).toBe(notFound);

    const material = await bob.client.callTool({
      name: 'add_material',
      arguments: { exam_id: examId, title: 't', content: '내용' },
    });
    expect(material.isError).toBe(true);

    const stats = await bob.client.callTool({ name: 'get_stats', arguments: { exam_id: examId } });
    expect(stats.isError).toBe(true);

    // Alice's exam is untouched by Bob's attempts.
    expect(payload((await alice.client.callTool({ name: 'list_questions', arguments: { exam_id: examId } }))).count).toBe(0);
    const ownSave = await alice.client.callTool({
      name: 'save_questions',
      arguments: { exam_id: examId, questions: [MCQ] },
    });
    expect(ownSave.isError).toBeFalsy();
    expect(payload(ownSave).saved).toBe(1);
  });
});
