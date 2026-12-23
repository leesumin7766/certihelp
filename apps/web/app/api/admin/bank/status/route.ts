import { NextResponse } from 'next/server';
import { z } from 'zod';
import { QUESTION_STATUSES, setSharedQuestionStatus } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, readBody, validate } from '@/lib/http';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

const StatusBody = z.object({
  ids: z.array(z.number().int().positive()).min(1, '문제를 하나 이상 고르세요.').max(500),
  status: z.enum(QUESTION_STATUSES, { error: 'status는 draft, published, hidden 중 하나여야 합니다.' }),
});

/** Admin: sets the status of several shared questions (publishing records the reviewer and the time). */
export async function POST(req: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  const parsed = validate(StatusBody, body.value);
  if (!parsed.ok) return apiError(400, parsed.message);
  const changed = await setSharedQuestionStatus(await getDb(), admin.user.id, parsed.data.ids, parsed.data.status);
  return NextResponse.json({ changed });
}
