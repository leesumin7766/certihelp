import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createExam } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, readBody, validate } from '@/lib/http';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

const ExamBody = z.object({
  name: z
    .string({ error: '시험 이름을 입력하세요.' })
    .trim()
    .min(1, '시험 이름을 입력하세요.')
    .max(100, '시험 이름은 100자 이하여야 합니다.'),
  subjects: z.array(z.string().trim().min(1, '과목 이름이 비어 있습니다.')).default([]),
  timeLimitMin: z
    .number({ error: '제한시간은 숫자(분)여야 합니다.' })
    .int('제한시간은 정수(분)여야 합니다.')
    .positive('제한시간은 1분 이상이어야 합니다.')
    .default(60),
  passScore: z
    .number({ error: '합격 점수는 숫자여야 합니다.' })
    .int('합격 점수는 정수여야 합니다.')
    .min(0, '합격 점수는 0~100 사이여야 합니다.')
    .max(100, '합격 점수는 0~100 사이여야 합니다.')
    .default(60),
});

export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const userId = auth.user.id;
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  const parsed = validate(ExamBody, body.value);
  if (!parsed.ok) return apiError(400, parsed.message);
  try {
    const exam = await createExam(await getDb(), userId, parsed.data);
    return NextResponse.json({ exam }, { status: 201 });
  } catch (err) {
    return apiError(400, err instanceof Error ? err.message : '시험을 등록하지 못했습니다.');
  }
}
