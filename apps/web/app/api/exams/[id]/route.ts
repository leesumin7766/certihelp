import { NextResponse } from 'next/server';
import { deleteExam, ExamPatch, updateExam } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId, readBody, validate } from '@/lib/http';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Updates the given fields of an exam the user owns. Other users' exams are 404. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const examId = parseId((await params).id);
  if (examId === null) return apiError(404, '시험을 찾을 수 없습니다.');
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  const parsed = validate(ExamPatch, body.value);
  if (!parsed.ok) return apiError(400, parsed.message);
  try {
    const exam = await updateExam(await getDb(), auth.user.id, examId, parsed.data);
    if (!exam) return apiError(404, '시험을 찾을 수 없습니다.');
    return NextResponse.json({ exam });
  } catch (err) {
    return apiError(400, err instanceof Error ? err.message : '시험을 수정하지 못했습니다.');
  }
}

/** Deletes an exam and all of its materials, questions, attempts and summaries. Other users' exams are 404. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const examId = parseId((await params).id);
  if (examId === null || !(await deleteExam(await getDb(), auth.user.id, examId))) {
    return apiError(404, '시험을 찾을 수 없습니다.');
  }
  return NextResponse.json({ deleted: true });
}
