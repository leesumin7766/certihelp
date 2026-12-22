import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createSharedQuestions,
  listSharedQuestions,
  countSharedByStatus,
  sharedSubjects,
  QUESTION_STATUSES,
  type QuestionStatus,
} from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId, readBody, validate } from '@/lib/http';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

const MAX_CREATE = 500;

/** Admin: shared questions of one certification, with filters (status, subject, text) and counts per status. */
export async function GET(req: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const sp = new URL(req.url).searchParams;
  const certId = parseId(sp.get('certId') ?? '');
  if (certId === null) return apiError(400, '자격증 번호(certId)가 필요합니다.');
  const status = sp.get('status') ?? '';
  if (status && !(QUESTION_STATUSES as readonly string[]).includes(status)) return apiError(400, '상태 값이 올바르지 않습니다.');
  const db = await getDb();
  const questions = await listSharedQuestions(db, certId, {
    status: (status || undefined) as QuestionStatus | undefined,
    subject: sp.get('subject') || undefined,
    q: sp.get('q') || undefined,
  });
  return NextResponse.json({
    questions,
    counts: await countSharedByStatus(db, certId),
    subjects: await sharedSubjects(db, certId),
  });
}

const CreateBody = z.object({
  certId: z.number({ error: '자격증 번호가 필요합니다.' }).int().positive(),
  questions: z.union([z.array(z.unknown()), z.object({ questions: z.array(z.unknown()) })]),
  status: z.enum(['draft', 'published']).optional(),
});

/** Admin: adds questions to a certification's bank (draft by default; status 'published' publishes them now). */
export async function POST(req: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  const parsed = validate(CreateBody, body.value);
  if (!parsed.ok) return apiError(400, parsed.message);
  const raws = Array.isArray(parsed.data.questions) ? parsed.data.questions : parsed.data.questions.questions;
  if (raws.length === 0) return apiError(400, '추가할 문제가 없습니다.');
  if (raws.length > MAX_CREATE) return apiError(400, `한 번에 ${MAX_CREATE}개까지 추가할 수 있습니다.`);
  try {
    const { saved, rejected } = await createSharedQuestions(await getDb(), admin.user.id, parsed.data.certId, raws, {
      status: parsed.data.status ?? 'draft',
    });
    return NextResponse.json({ saved: saved.length, rejected }, { status: 201 });
  } catch (err) {
    return apiError(400, err instanceof Error ? err.message : '문제를 추가하지 못했습니다.');
  }
}
