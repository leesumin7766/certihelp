'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { GoalStatus } from '@certihelp/core';
import { GOAL_STATUS_LABEL, GOAL_STATUS_ORDER } from '@/lib/schedule-labels';

export interface GoalCardData {
  id: number;
  status: GoalStatus;
  targetDate: string;
  daysLeftLabel: string;
  certName: string;
  sessionLabel: string | null;
  examId: number | null;
  examName: string | null;
  questionCount: number;
}

const STATUS_BADGE: Record<GoalStatus, string> = {
  planned: 'bg-indigo-100 text-indigo-800',
  applied: 'bg-sky-100 text-sky-800',
  passed: 'bg-emerald-100 text-emerald-800',
  failed: 'bg-rose-100 text-rose-800',
};

/** A 목표 시험 on the dashboard: D-day, linked study space shortcuts, status change and delete. */
export function GoalCard({ goal }: { goal: GoalCardData }) {
  const router = useRouter();
  const [busy, setBusy] = useState<'status' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function changeStatus(status: GoalStatus) {
    setBusy('status');
    setError(null);
    try {
      const res = await fetch(`/api/goals/${goal.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? '상태를 바꾸지 못했습니다.');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '상태를 바꾸지 못했습니다.');
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!window.confirm('이 목표 시험을 삭제할까요? 연결된 학습 공간과 문제는 그대로 남습니다.')) return;
    setBusy('delete');
    setError(null);
    try {
      const res = await fetch(`/api/goals/${goal.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? '삭제하지 못했습니다.');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '삭제하지 못했습니다.');
      setBusy(null);
    }
  }

  return (
    <article className="flex h-full flex-col gap-3 rounded-lg border border-slate-200 bg-white p-5 shadow-sm break-keep" data-testid="goal-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-slate-900">{goal.certName}</h3>
          {goal.sessionLabel && <p className="mt-0.5 text-sm text-slate-600">{goal.sessionLabel}</p>}
        </div>
        <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE[goal.status]}`}>
          {GOAL_STATUS_LABEL[goal.status]}
        </span>
      </div>
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-slate-700">
        <span className="text-2xl font-bold text-indigo-700 whitespace-nowrap" data-testid="goal-dday">
          {goal.daysLeftLabel}
        </span>
        <span>목표일 {goal.targetDate.replaceAll('-', '.')}</span>
      </p>
      {goal.examId !== null && (
        <p className="text-sm text-slate-600">
          학습 공간 <span className="font-medium text-slate-900">{goal.examName}</span> · 문제 {goal.questionCount}개
        </p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        {goal.examId !== null && (
          <Link
            href={`/exams/${goal.examId}`}
            className="inline-flex items-center rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
          >
            학습 공간 열기
          </Link>
        )}
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <span className="whitespace-nowrap">진행 상태</span>
          <select
            aria-label="진행 상태"
            value={goal.status}
            disabled={busy !== null}
            onChange={(e) => changeStatus(e.target.value as GoalStatus)}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm disabled:opacity-60"
          >
            {GOAL_STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {GOAL_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={remove}
          disabled={busy !== null}
          className="whitespace-nowrap rounded-md px-2 py-1 text-sm text-rose-700 hover:bg-rose-50 disabled:opacity-60"
        >
          {busy === 'delete' ? '삭제 중…' : '삭제'}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-rose-700">
          {error}
        </p>
      )}
    </article>
  );
}
