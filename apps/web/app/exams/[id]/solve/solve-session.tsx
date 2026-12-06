'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { Mode, StartAttemptResult } from '@/lib/types';
import { MockSession } from './mock-session';
import { PracticeSession } from './practice-session';

interface Props {
  examId: number;
  mode: Mode;
  subject?: string;
  count?: number;
  wrong: boolean;
}

/** Creates the attempt through the JSON API once, then hands over to the mode-specific session UI. */
export function SolveSession({ examId, mode, subject, count, wrong }: Props) {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: StartAttemptResult }>({
    status: 'loading',
  });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // React StrictMode runs effects twice in development
    started.current = true;
    (async () => {
      const res = await fetch('/api/attempts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ examId, mode, subject, count, wrong }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setState({ status: 'error', message: json.error ?? '시험을 시작하지 못했습니다.' });
        return;
      }
      setState({ status: 'ready', data: json as StartAttemptResult });
    })().catch(() => setState({ status: 'error', message: '네트워크 오류로 시작하지 못했습니다.' }));
  }, [examId, mode, subject, count, wrong]);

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
    <MockSession data={state.data} />
  ) : (
    <PracticeSession examId={examId} data={state.data} wrong={wrong} />
  );
}
