'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Button, LinkButton } from '../../_components/ui';

export interface PrepareSession {
  /** The session id, or the predicted key `pred:…` (a goal then waits for the official round). */
  key: string;
  label: string;
  examStart: string;
  predicted: boolean;
}

const inputClass =
  'mt-1 h-10 w-full rounded-[10px] border border-slate-300 bg-white px-3 text-[15px] shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200';

/**
 * "이 시험 준비하기". Signed out: a sign-up link that comes back to this page. Signed in: pick a session (or a custom
 * target date) and create the 목표 시험 with its study space.
 */
export function PrepareForm({
  certSlug,
  certName,
  sessions,
  preselectedKey,
  today,
  signedIn,
  returnPath,
}: {
  certSlug: string;
  certName: string;
  sessions: PrepareSession[];
  preselectedKey: string | null;
  today: string;
  signedIn: boolean;
  returnPath: string;
}) {
  const initial =
    preselectedKey !== null && sessions.some((s) => s.key === preselectedKey)
      ? preselectedKey
      : sessions.length > 0
        ? sessions[0].key
        : 'custom';
  const [choice, setChoice] = useState(initial);
  const [customDate, setCustomDate] = useState('');
  const [createSpace, setCreateSpace] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ examId: number | null; targetDate: string } | null>(null);

  if (!signedIn) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-5">
        <p className="t-body text-slate-800">회원가입하면 목표 시험을 등록하고, 이 자격증 전용 학습 공간과 D-day를 받을 수 있어요.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <LinkButton href={`/sign-up?next=${encodeURIComponent(returnPath)}`}>회원가입하고 준비 시작</LinkButton>
          <LinkButton href={`/sign-in?next=${encodeURIComponent(returnPath)}`} variant="secondary">
            이미 계정이 있어요
          </LinkButton>
        </div>
      </div>
    );
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body =
      choice === 'custom'
        ? { certSlug, targetDate: customDate || null, createStudySpace: createSpace }
        : choice.startsWith('pred:')
          ? { certSlug, predictedKey: choice, createStudySpace: createSpace }
          : { certSlug, sessionId: Number(choice), createStudySpace: createSpace };
    setPending(true);
    setError(null);
    try {
      const res = await fetch('/api/goals', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? '목표 시험을 등록하지 못했습니다. 다시 시도하세요.');
        return;
      }
      setDone({ examId: json.examId ?? null, targetDate: json.goal.targetDate });
    } catch {
      setError('네트워크 오류로 등록하지 못했습니다. 연결을 확인하고 다시 시도하세요.');
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return (
      <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-[15px] text-emerald-900">
        <p className="font-semibold">{certName} 목표 시험이 등록되었습니다. (목표일 {done.targetDate.replaceAll('-', '.')})</p>
        <p className="mt-1">
          {done.examId !== null ? '학습 공간에서 문제를 추가하고 연습을 시작하세요.' : '대시보드에서 D-day를 확인하세요.'}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <LinkButton href="/">대시보드에서 D-day 보기</LinkButton>
          {done.examId !== null && (
            <LinkButton href={`/exams/${done.examId}`} variant="secondary">
              학습 공간 열기
            </LinkButton>
          )}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]" aria-label="목표 시험 등록">
      <fieldset className="space-y-2">
        <legend className="t-body font-medium text-slate-800">응시할 회차</legend>
        {sessions.map((s) => (
          <label key={s.key} className="flex items-center gap-2 text-[15px] text-slate-800" data-predicted={s.predicted ? 'true' : 'false'}>
            <input
              type="radio"
              name="session"
              value={s.key}
              checked={choice === s.key}
              onChange={() => setChoice(s.key)}
              className="h-4 w-4"
            />
            <span>{s.label}</span>
            {s.predicted && (
              <span className="inline-flex whitespace-nowrap rounded-full border border-dashed border-slate-400 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                예상
              </span>
            )}
          </label>
        ))}
        {sessions.some((s) => s.predicted) && (
          <p className="pl-6 text-xs text-slate-500">예상 회차를 고르면 공식 일정이 나올 때 목표일을 자동으로 맞춰 드려요.</p>
        )}
        <label className="flex items-center gap-2 text-[15px] text-slate-800">
          <input
            type="radio"
            name="session"
            value="custom"
            checked={choice === 'custom'}
            onChange={() => setChoice('custom')}
            className="h-4 w-4"
          />
          <span>{sessions.length > 0 ? '회차가 없거나 다른 날짜로 정하기' : '직접 목표 날짜 정하기'}</span>
        </label>
        {choice === 'custom' && (
          <div className="pl-6">
            <label className="block text-sm text-slate-700">
              목표 날짜
              <input
                type="date"
                name="targetDate"
                min={today}
                required
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className={inputClass}
              />
            </label>
            <p className="mt-1 text-xs text-slate-500">일정이 확정되면 학습 공간 설정에서 다시 확인하세요.</p>
          </div>
        )}
      </fieldset>
      <label className="flex items-center gap-2 text-[15px] text-slate-800">
        <input type="checkbox" checked={createSpace} onChange={(e) => setCreateSpace(e.target.checked)} className="h-4 w-4" />
        <span>학습 공간 함께 만들기 (과목·시험 시간·합격 기준이 자동으로 채워집니다)</span>
      </label>
      <Button type="submit" disabled={pending || (choice === 'custom' && !customDate)} className="w-full">
        {pending ? '등록 중…' : '목표 시험 등록하기'}
      </Button>
      {error && (
        <p role="alert" className="text-[14px] text-rose-700">
          {error}
        </p>
      )}
    </form>
  );
}
