import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getExam, getMaterialChunks, saveQuestions } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { MODELS } from '@/lib/byok';
import { apiError, parseId, readBody, validate } from '@/lib/http';
import { buildContext, buildSystemPrompt, buildUserPrompt, callAnthropic, extractJsonArray } from '@/lib/generate';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

const GenerateBody = z.object({
  subject: z.string().trim().min(1, '과목 이름이 비어 있습니다.').optional(),
  count: z
    .number({ error: '개수는 숫자여야 합니다.' })
    .int('개수는 정수여야 합니다.')
    .min(1, '개수는 1~20 사이여야 합니다.')
    .max(20, '개수는 1~20 사이여야 합니다.'),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
  useMaterials: z.boolean().default(false),
  model: z.enum(MODELS, { error: '지원하지 않는 모델입니다.' }),
});

/**
 * POST /api/exams/[id]/generate
 * Header x-user-api-key: the user's own Anthropic key. It is used for one upstream call and is never
 * stored, logged, or echoed back.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const userId = auth.user.id;
  const examId = parseId((await params).id);
  const db = await getDb();
  const exam = examId === null ? null : await getExam(db, userId, examId);
  if (examId === null || !exam) return apiError(404, '시험을 찾을 수 없습니다.');

  const apiKey = req.headers.get('x-user-api-key')?.trim() ?? '';
  if (apiKey === '') return apiError(401, 'API 키가 없습니다. 설정 화면에서 키를 입력하세요.');

  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  const parsed = validate(GenerateBody, body.value);
  if (!parsed.ok) return apiError(400, parsed.message);
  const input = parsed.data;

  if (input.subject && exam.subjects.length > 0 && !exam.subjects.includes(input.subject)) {
    return apiError(400, '이 시험에 등록되지 않은 과목입니다.');
  }

  let context: string | undefined;
  if (input.useMaterials) {
    // Prefer chunks that mention the subject; if none do, ground on the exam's materials as a whole.
    let chunks = input.subject ? await getMaterialChunks(db, userId, examId, { query: input.subject }) : [];
    if (chunks.length === 0) chunks = await getMaterialChunks(db, userId, examId);
    if (chunks.length === 0) {
      return apiError(400, '이 시험에 등록된 자료가 없습니다. 자료를 먼저 추가하거나 \'참고 자료 사용\'을 끄세요.');
    }
    context = buildContext(chunks);
  }

  const upstream = await callAnthropic({
    apiKey,
    model: input.model,
    system: buildSystemPrompt(),
    user: buildUserPrompt({ subject: input.subject, count: input.count, difficulty: input.difficulty, context }),
  });
  if (!upstream.ok) return apiError(upstream.status, upstream.message);

  const items = extractJsonArray(upstream.text);
  if (items === null) {
    return apiError(502, 'AI 응답을 문제 JSON 배열로 해석하지 못했습니다. 다시 시도하세요.');
  }

  const { saved, rejected } = await saveQuestions(db, userId, examId, items.slice(0, input.count), 'api');
  return NextResponse.json({ saved: saved.length, rejected }, { headers: { 'cache-control': 'no-store' } });
}
