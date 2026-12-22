import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  type Question,
  getExam,
  getWrongAnswers,
  listQuestions,
  startAttempt,
  weakestSubject,
} from '@certihelp/core';
import { getDb } from '@/lib/db';
import { toPublic } from '@/lib/attempt-view';
import { apiError, readBody, validate } from '@/lib/http';
import type { StartAttemptResult } from '@/lib/types';
import { requireApiUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

const MAX_COUNT = 100;

const StartBody = z.object({
  examId: z.number({ error: '시험 번호가 필요합니다.' }).int().positive('시험 번호가 올바르지 않습니다.'),
  mode: z.enum(['practice', 'mock'], { error: 'mode는 practice 또는 mock이어야 합니다.' }),
  subject: z.string().trim().min(1).optional(),
  count: z
    .number()
    .int('문제 수는 정수여야 합니다.')
    .min(1, '문제 수는 1 이상이어야 합니다.')
    .max(MAX_COUNT, `문제 수는 ${MAX_COUNT} 이하여야 합니다.`)
    .optional(),
  wrong: z.boolean().optional(),
  /** 'weak': practise the subject with the lowest correct rate (when none qualifies, all subjects). */
  focus: z.enum(['weak'], { error: 'focus는 weak만 지정할 수 있습니다.' }).optional(),
});

function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const userId = auth.user.id;
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  const parsed = validate(StartBody, body.value);
  if (!parsed.ok) return apiError(400, parsed.message);
  const { examId, mode, wrong } = parsed.data;

  const db = await getDb();
  const exam = await getExam(db, userId, examId);
  if (!exam) return apiError(404, '시험을 찾을 수 없습니다.');
  const subject =
    parsed.data.subject ?? (parsed.data.focus === 'weak' ? (await weakestSubject(db, userId, examId)) ?? undefined : undefined);

  const limit = parsed.data.count ?? (mode === 'mock' ? MAX_COUNT : 20);
  let chosen: Question[];
  if (wrong) {
    // Wrong-note mode: every question whose most recent recorded answer is wrong, shuffled, then capped.
    const pool = (await getWrongAnswers(db, userId, examId, Number.MAX_SAFE_INTEGER))
      .map((w) => w.question)
      .filter((q) => subject === undefined || q.subject === subject);
    chosen = shuffle(pool).slice(0, limit);
    if (chosen.length === 0) return apiError(400, '오답노트에 풀 문제가 없습니다.');
  } else {
    chosen = await listQuestions(db, userId, examId, { subject, random: true, limit });
    if (chosen.length === 0) return apiError(400, '출제할 문제가 없습니다. 먼저 문제를 가져오세요.');
  }

  const attempt = await startAttempt(db, userId, examId, mode, chosen.map((q) => q.id));
  const result: StartAttemptResult = {
    attemptId: attempt.id,
    mode,
    startedAt: attempt.startedAt,
    exam: { name: exam.name, timeLimitMin: exam.timeLimitMin },
    questions: chosen.map(toPublic),
  };
  return NextResponse.json(result, { status: 201 });
}
