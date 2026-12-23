'use client';

import Link from 'next/link';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FOCUS_RING } from './ui';

const KEY = 'certihelp.onboarding.dismissed.v1';

const STEPS = [
  { title: '시험 고르기', body: '일정에서 자격증과 회차를 고르고 목표 시험으로 등록하세요.', href: '/schedules' },
  { title: '문제 만들기', body: 'AI를 연결하거나 문제 JSON을 붙여넣어 학습 공간을 채우세요.', href: '/guide' },
  { title: '풀고 복습하기', body: '연습 모드로 풀고, 틀린 문제는 오답노트에서 다시 풀어요.', href: '/study' },
];

/**
 * "처음이세요?" as one dismissible card. Dismissing it stores a flag on this device; it stays hidden after that.
 * Renders nothing until the device flag is known, so a dismissed card does not flash.
 */
export function OnboardingCard() {
  const [state, setState] = useState<'unknown' | 'open' | 'closed'>('unknown');
  useEffect(() => {
    setState(window.localStorage.getItem(KEY) === '1' ? 'closed' : 'open');
  }, []);
  if (state !== 'open') return null;
  return (
    <section aria-labelledby="onboarding-heading" className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-5" data-testid="onboarding-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="onboarding-heading" className="t-section text-slate-900">
            처음이세요? 3단계면 충분해요
          </h2>
          <p className="t-meta mt-0.5">시험 고르기 → 문제 만들기 → 풀고 복습하기</p>
        </div>
        <button
          type="button"
          aria-label="처음 안내 닫기"
          onClick={() => {
            window.localStorage.setItem(KEY, '1');
            setState('closed');
          }}
          className={`-m-1 rounded-[10px] p-1.5 text-slate-500 hover:bg-white hover:text-slate-900 ${FOCUS_RING}`}
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
      <ol className="mt-4 grid gap-3 md:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-3 rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white">
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="t-body font-semibold text-slate-900">{s.title}</p>
              <p className="t-meta mt-0.5">{s.body}</p>
              <Link href={s.href} className={`mt-1.5 inline-block rounded text-[13px] font-medium text-indigo-700 hover:underline ${FOCUS_RING}`}>
                바로가기 →
              </Link>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
