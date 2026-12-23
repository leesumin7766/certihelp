'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { formatDateTime, MODE_LABEL } from '@/lib/format';
import type { AttemptDetailResult, Mode, ResumeInfo, StartAttemptResult } from '@/lib/types';
import { MockSession } from './mock-session';
import { PracticeSession } from './practice-session';

interface Props {
  examId: number;
  mode: Mode;
  subject?: string;
  /** 'weak' asks the server for the weakest subject (취약 과목) instead of a fixed subject. */
  focus?: 'weak';
  count?: number;
  wrong: boolean;
  /** Mock only: the real-format mock to start ('full' or 'quick'). */
  kind?: 'full' | 'quick';
  /** Practice only: 'daily' starts today's practice set. */
  set?: 'daily';
  /** An unfinished attempt of this mode exists: ask whether to continue it or start over. */
  resume?: ResumeInfo;
}

type State =
  | { status: 'choose'; resume: ResumeInfo }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: AttemptDetailResult };

async function errorMessage(res: Response, fallback: string): Promise<string> {
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  return json.error ?? fallback;
}

/**
 * Chooses how the attempt starts (new, or continue an unfinished one), then hands over to the
 * mode-specific session UI. The attempt is created through the JSON API, never by the page itself.
 */
export function SolveSession({ examId, mode, subject, focus, count, wrong, kind, set, resume }: Props) {
  const [state, setState] = useState<State>(() => (resume ? { status: 'choose', resume } : { status: 'loading' }));
  const started = useRef(false);

  async function startNew(): Promise<void> {
    setState({ status: 'loading' });
    const res = await fetch('/api/attempts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ examId, mode, subject, focus, count, wrong, kind, set }),
    });
    if (!res.ok) {
      setState({ status: 'error', message: await errorMessage(res, '시험을 시작하지 못했습니다.') });
      return;
    }
    const json = (await res.json()) as StartAttemptResult;
    setState({ status: 'ready', data: { ...json, answers: [] } });
  }

  async function continueAttempt(attemptId: number): Promise<void> {
    setState({ status: 'loading' });
    const res = await fetch(`/api/attempts/${attemptId}`);
    if (res.status === 409) return startNew(); // finished in another tab meanwhile: nothing left to continue
    if (!res.ok) {
      setState({ status: 'error', message: await errorMessage(res, '응시를 이어서 불러오지 못했습니다.') });
      return;
    }
    setState({ status: 'ready', data: (await res.json()) as AttemptDetailResult });
  }

  async function restart(attemptId: number): Promise<void> {
    setState({ status: 'loading' });
    const res = await fetch(`/api/attempts/${attemptId}/abandon`, { method: 'POST' });
    // 409: already finished elsewhere. Either way the old attempt is no longer open, so start fresh.
    if (!res.ok && res.status !== 409) {
      setState({ status: 'error', message: await errorMessage(res, '이전 응시를 중단하지 못했습니다.') });
      return;
    }
    return startNew();
  }

  /** Any network failure while switching state lands on the error view. */
  function run(task: () => Promise<void>) {
    task().catch(() => setState({ status: 'error', message: '네트워크 오류로 시작하지 못했습니다.' }));
  }

  useEffect(() => {
    if (resume || started.current) return; // a resume choice waits for the user; StrictMode runs effects twice
    started.current = true;
    run(startNew);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId, mode, subject, focus, count, wrong, kind, set]);

  if (state.status === 'choose') {
    const r = state.resume;
    return (
      <div data-testid="resume-card" className="mx-auto max-w-lg space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-sm text-slate-500">{MODE_LABEL[mode]}</p>
        <h1 className="text-lg font-semibold">진행 중인 응시가 있습니다</h1>
        <p className="text-sm text-slate-700">
          ({r.answered}/{r.total} 답함, {formatDateTime(r.startedAt)} 시작)
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            data-testid="resume-btn"
            onClick={() => run(() => continueAttempt(r.attemptId))}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            이어서 풀기
          </button>
          <button
            type="button"
            data-testid="restart-btn"
            onClick={() => run(() => restart(r.attemptId))}
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50"
          >
            새로 시작
          </button>
        </div>
        <p className="text-xs text-slate-500">
          새로 시작하면 이전 응시는 점수 없이 중단됩니다. 그동안 푼 답은 통계와 오답노트에 그대로 반영됩니다.
        </p>
      </div>
    );
  }
  if (state.status === 'loading') {
    return <p className="py-20 text-center text-slate-600">문제를 준비하는 중입니다...</p>;
  }
  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-md space-y-4 rounded-lg border border-slate-200 bg-white p-6 text-center">
        <p role="alert" className="text-slate-800">
          {state.message}
        </p>
        <Link href={`/exams/${examId}`} className="inline-block text-sm font-medium text-indigo-700 hover:underline">
          대시보드로 돌아가기
        </Link>
      </div>
    );
  }
  return mode === 'mock' ? (
    <MockSession data={state.data} kind={kind ?? 'full'} />
  ) : (
    <PracticeSession examId={examId} data={state.data} wrong={wrong} />
  );
}
