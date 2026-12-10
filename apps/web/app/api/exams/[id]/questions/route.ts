import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getExam, saveQuestions } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId, readBody, validate } from '@/lib/http';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

const MAX_IMPORT = 500;

/** Accepts a bare array of questions or { "questions": [...] }. Per-question checks happen in core. */
const ImportBody = z.union([
  z.array(z.unknown()),
  z.object({ questions: z.array(z.unknown()) }),
]);

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const userId = auth.user.id;
  const examId = parseId((await params).id);
  const db = await getDb();
  if (examId === null || !(await getExam(db, userId, examId))) return apiError(404, '시험을 찾을 수 없습니다.');

  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  const parsed = validate(ImportBody, body.value);
  if (!parsed.ok) return apiError(400, '문제 배열 또는 {"questions": [...]} 형식이어야 합니다.');

  const raws = Array.isArray(parsed.data) ? parsed.data : parsed.data.questions;
  if (raws.length === 0) return apiError(400, '가져올 문제가 없습니다.');
  if (raws.length > MAX_IMPORT) return apiError(400, `한 번에 ${MAX_IMPORT}개까지 가져올 수 있습니다.`);

  const { saved, rejected } = await saveQuestions(db, userId, examId, raws, 'import');
  return NextResponse.json({ saved: saved.length, rejected });
}
