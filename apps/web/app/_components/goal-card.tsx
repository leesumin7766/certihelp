'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { GoalStatus, SessionStage } from '@certihelp/core';
import { GOAL_STATUS_LABEL, GOAL_STATUS_ORDER } from '@/lib/schedule-labels';

export interface GoalCardData {
  id: number;
  status: GoalStatus;
  targetDate: string;
  daysLeftLabel: string;
  certName: string;
  sessionLabel: string | null;
  /** The goal waits for a predicted round: D-day is labelled 예상 and the card says it will update itself. */
  predicted: boolean;
  /** The official date replaced the predicted one: shown once in a banner until dismissed. */
  dateChangeNotice: { from: string; to: string } | null;
  examId: number | null;
  examName: string | null;
  questionCount: number;
  /** Distinct questions answered at least once, and the goal's target (3× the certification's questions). */
  answered: number;
  target: number;
  /** The bank is smaller than the target: show the add-questions hint. */
  bankShort: boolean;
  /** The stage of the round this goal is for, or null for a custom date. */
  stage: SessionStage | null;
  /** The practical goal of the same round, when it exists (then the next-stage prompt is not shown). */
  nextStageGoalId: number | null;
}

const STATUS_BADGE: Record<GoalStatus, string> = {
  planned: 'bg-indigo-50 text-indigo-800 ring-indigo-200',
  applied: 'bg-sky-50 text-sky-800 ring-sky-200',
  passed: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  failed: 'bg-rose-50 text-rose-800 ring-rose-200',
};

/** A 목표 시험 on the dashboard: D-day, linked study space shortcuts, status change and delete. */
export function GoalCard({ goal }: { goal: GoalCardData }) {
  const router = useRouter();
  const [busy, setBusy] = useState<'status' | 'delete' | 'notice' | 'next' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [noticeHidden, setNoticeHidden] = useState(false);
  // The practical round has no date yet: the user picks one in the inline form.
  const [needDate, setNeedDate] = useState(false);
  const [practicalDate, setPracticalDate] = useState('');

  const showNextStagePrompt = goal.status === 'passed' && goal.stage === 'written';

  async function startPractical(targetDate: string | null) {
    setBusy('next');
    setError(null);
    try {
      const res = await fetch(`/api/goals/${goal.id}/next-stage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(targetDate ? { targetDate } : {}),
      });
      const json = (await res.json().catch(() => ({}))) as { status?: string; error?: string };
      if (!res.ok) throw new Error(json.error ?? '실기 준비를 시작하지 못했습니다.');
      if (json.status === 'needs-date') {
        setNeedDate(true);
        return;
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '실기 준비를 시작하지 못했습니다.');
    } finally {
      setBusy(null);
    }
  }

  async function dismissNotice() {
    setBusy('notice');
    setError(null);
    try {
      const res = await fetch(`/api/goals/${goal.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ dismissNotice: true }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? '확인 처리하지 못했습니다.');
      setNoticeHidden(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '확인 처리하지 못했습니다.');
    } finally {
      setBusy(null);
    }
  }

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
    <article
      id={`goal-${goal.id}`}
      className={`flex h-full flex-col gap-3 rounded-2xl border bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] break-keep ${
        goal.predicted ? 'border-dashed border-slate-400' : 'border-slate-200'
      }`}
      data-testid="goal-card"
      data-predicted={goal.predicted ? 'true' : 'false'}
    >
      {goal.dateChangeNotice && !noticeHidden && (
        <div role="status" data-testid="goal-date-notice" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p>
            공식 일정이 확정되어 시험일이 <span className="t-num font-semibold">{goal.dateChangeNotice.from}</span> →{' '}
            <span className="t-num font-semibold">{goal.dateChangeNotice.to}</span>으로 바뀌었습니다.
          </p>
          <button
            type="button"
            onClick={dismissNotice}
            disabled={busy !== null}
            className="h-8 whitespace-nowrap rounded-[10px] bg-white px-3 text-[13px] font-medium text-amber-950 ring-1 ring-inset ring-amber-400 hover:bg-amber-100 disabled:opacity-60"
          >
            확인
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="t-section text-slate-900">{goal.certName}</h3>
          {goal.sessionLabel && <p className="mt-0.5 text-sm text-slate-600">{goal.sessionLabel}</p>}
        </div>
        <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${STATUS_BADGE[goal.status]}`}>
          {GOAL_STATUS_LABEL[goal.status]}
        </span>
      </div>
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-slate-700">
        <span className="t-num text-[28px] leading-8 text-indigo-700 whitespace-nowrap" data-testid="goal-dday">
          {goal.predicted ? `예상 ${goal.daysLeftLabel}` : goal.daysLeftLabel}
        </span>
        <span>{goal.predicted ? '예상 목표일' : '목표일'} {goal.targetDate.replaceAll('-', '.')}</span>
      </p>
      {goal.predicted && (
        <p className="text-sm text-slate-600" data-testid="goal-predicted-note">
          공식 일정이 나오면 자동으로 맞춰 드려요.
        </p>
      )}
      {showNextStagePrompt && goal.nextStageGoalId === null && (
        <div data-testid="next-stage-prompt" className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-950">
          <p className="font-semibold">필기 합격을 축하해요! 실기 준비로 넘어갈까요?</p>
          {needDate ? (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (practicalDate) void startPractical(practicalDate);
              }}
            >
              <label className="flex flex-col gap-1 text-[13px] text-emerald-900">
                실기 시험일
                <input
                  type="date"
                  name="practicalDate"
                  required
                  value={practicalDate}
                  onChange={(e) => setPracticalDate(e.target.value)}
                  className="h-9 rounded-[10px] border border-emerald-400 bg-white px-2 text-[14px]"
                />
              </label>
              <button
                type="submit"
                disabled={busy !== null || !practicalDate}
                className="h-9 whitespace-nowrap rounded-[10px] bg-emerald-700 px-3 text-[13px] font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                이 날짜로 실기 준비
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => void startPractical(null)}
              disabled={busy !== null}
              className="h-9 whitespace-nowrap rounded-[10px] bg-emerald-700 px-3 text-[13px] font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {busy === 'next' ? '준비 중…' : '실기 준비 시작'}
            </button>
          )}
        </div>
      )}
      {showNextStagePrompt && goal.nextStageGoalId !== null && (
        <p className="text-sm text-emerald-800" data-testid="next-stage-linked">
          실기 준비가 시작되어 있어요.{' '}
          <a href={`#goal-${goal.nextStageGoalId}`} className="font-medium underline-offset-2 hover:underline">
            실기 목표 보기
          </a>
        </p>
      )}
      {goal.examId !== null && (
        <p className="text-sm text-slate-600">
          학습 공간 <span className="font-medium text-slate-900">{goal.examName}</span> · 문제 {goal.questionCount}개
        </p>
      )}
      <p className="t-num text-sm text-slate-800" data-testid="goal-progress">
        푼 문제 {goal.answered} / 목표 {goal.target}
      </p>
      {goal.bankShort && goal.examId !== null && (
        <p className="text-sm">
          <Link href={`/exams/${goal.examId}`} className="font-medium text-indigo-700 hover:underline">
            문제를 더 추가하면 실전처럼 연습할 수 있어요
          </Link>
        </p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        {goal.examId !== null && (
          <Link
            href={`/exams/${goal.examId}`}
            className="inline-flex h-8 items-center rounded-[10px] bg-indigo-600 px-3 text-[13px] font-medium text-white shadow-sm hover:bg-indigo-700"
          >
            학습 공간 열기
          </Link>
        )}
        <Link
          href={`/goals/${goal.id}/plan`}
          className="inline-flex h-8 items-center rounded-[10px] px-2 text-[13px] font-medium text-indigo-700 hover:bg-indigo-50"
        >
          학습 계획 보기
        </Link>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <span className="whitespace-nowrap">진행 상태</span>
          <select
            aria-label="진행 상태"
            value={goal.status}
            disabled={busy !== null}
            onChange={(e) => changeStatus(e.target.value as GoalStatus)}
            className="h-8 rounded-[10px] border border-slate-300 bg-white px-2 text-[13px] disabled:opacity-60"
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
          className="h-8 whitespace-nowrap rounded-[10px] px-2 text-[13px] text-rose-700 hover:bg-rose-50 disabled:opacity-60"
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
