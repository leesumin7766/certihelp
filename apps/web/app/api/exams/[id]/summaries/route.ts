import { NextResponse } from 'next/server';
import { getExam, saveSummary, SummaryInput } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, parseId, readBody, validate } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const examId = parseId((await params).id);
  const db = await getDb();
  if (examId === null || !(await getExam(db, examId))) return apiError(404, '시험을 찾을 수 없습니다.');

  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  const parsed = validate(SummaryInput, body.value);
  if (!parsed.ok) return apiError(400, parsed.message);

  const summary = await saveSummary(db, examId, parsed.data);
  return NextResponse.json({ summary }, { status: 201 });
}
