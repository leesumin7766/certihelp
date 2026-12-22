import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getActiveAttempt, getAttempt, getExam } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { isAnsweredSelection } from '@/lib/attempt-view';
import { parseId } from '@/lib/http';
import type { ResumeInfo } from '@/lib/types';
import { SolveSession } from './solve-session';
import { requireUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

type Search = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SolvePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const user = await requireUser();
  const userId = user.id;
  const examId = parseId((await params).id);
  const db = await getDb();
  const exam = examId === null ? null : await getExam(db, userId, examId);
  if (!exam || examId === null) notFound();

  const sp = await searchParams;
  const mode = first(sp.mode);
  if (mode !== 'practice' && mode !== 'mock') {
    return (
      <div className="mx-auto max-w-md space-y-4 rounded-lg border border-slate-200 bg-white p-6">
        <h1 className="text-xl font-semibold">모드를 선택하세요</h1>
        <p className="text-sm text-slate-600">연습(practice) 또는 모의고사(mock) 모드로 시작할 수 있습니다.</p>
        <Link href={`/exams/${examId}`} className="text-sm font-medium text-indigo-700 hover:underline">
          대시보드로 돌아가기
        </Link>
      </div>
    );
  }

  const subject = first(sp.subject)?.trim() || undefined;
  const focus = first(sp.focus) === 'weak' && !subject ? ('weak' as const) : undefined;
  const countNum = Number(first(sp.count));
  const count = Number.isInteger(countNum) && countNum >= 1 && countNum <= 100 ? countNum : undefined;
  const wrong = first(sp.wrong) === '1';
  // Real-format mock: full (default) or quick. Ignored for practice.
  const kind = mode === 'mock' ? (first(sp.kind) === 'quick' ? ('quick' as const) : ('full' as const)) : undefined;
  // Practice: the daily set (오늘의 연습 세트) instead of a subject or the whole bank.
  const set = mode === 'practice' && first(sp.set) === 'daily' ? ('daily' as const) : undefined;

  // An unfinished attempt of this mode can be continued. Wrong-note runs and ?new=1 always start fresh.
  let resume: ResumeInfo | undefined;
  if (!wrong && first(sp.new) !== '1') {
    const active = await getActiveAttempt(db, userId, examId, mode);
    if (active) {
      const detail = (await getAttempt(db, userId, active.id))!;
      resume = {
        attemptId: active.id,
        startedAt: active.startedAt,
        answered: detail.answers.filter((a) => isAnsweredSelection(a.selected)).length,
        total: active.total ?? 0,
      };
    }
  }

  return (
    <SolveSession
      examId={examId}
      mode={mode}
      subject={subject}
      focus={focus}
      count={count}
      wrong={wrong}
      kind={kind}
      set={set}
      resume={resume}
    />
  );
}
