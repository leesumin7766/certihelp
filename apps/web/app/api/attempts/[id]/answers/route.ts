import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAttempt, getQuestion, recordAnswer } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId, readBody, validate } from '@/lib/http';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

const AnswerBody = z.object({
  questionId: z.number({ error: '문제 번호가 필요합니다.' }).int().positive('문제 번호가 올바르지 않습니다.'),
  selected: z.union([z.number().int(), z.string(), z.null()], { error: 'selected는 보기 번호, 문자열 또는 null이어야 합니다.' }),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const userId = auth.user.id;
  const attemptId = parseId((await params).id);
  const db = await getDb();
  const attempt = attemptId === null ? null : await getAttempt(db, userId, attemptId);
  if (!attempt) return apiError(404, '응시 기록을 찾을 수 없습니다.');
  if (attempt.finishedAt) return apiError(409, '이미 제출된 시험입니다.');

  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  const parsed = validate(AnswerBody, body.value);
  if (!parsed.ok) return apiError(400, parsed.message);
  const { questionId, selected } = parsed.data;

  const question = await getQuestion(db, userId, questionId);
  if (!question) return apiError(404, '문제를 찾을 수 없습니다.');
  if (question.type === 'multiple_choice') {
    if (typeof selected !== 'number' || selected < 0 || selected >= question.choices.length) {
      return apiError(400, `보기 번호는 0~${question.choices.length - 1} 사이여야 합니다.`);
    }
  } else if (typeof selected === 'number') {
    return apiError(400, '주관식 문제는 문자열로 답해야 합니다.');
  }

  try {
    const { isCorrect } = await recordAnswer(db, userId, attempt.id, questionId, selected);
    if (attempt.mode === 'practice') {
      return NextResponse.json({ isCorrect, answer: question.answer, explanation: question.explanation });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiError(400, err instanceof Error ? err.message : '답안을 저장하지 못했습니다.');
  }
}
