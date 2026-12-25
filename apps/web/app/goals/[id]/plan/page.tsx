import Link from 'next/link';
import { notFound } from 'next/navigation';
import { buildStudyPlan, todayInSeoul, type PlanWeek } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { parseId } from '@/lib/http';
import { dDayOf } from '@/lib/schedule-view';
import { requireUser } from '@/lib/session';
import { Card, LinkButton, SectionHeader } from '../../../_components/ui';
import { buttonClass, FOCUS_RING } from '../../../_components/ui';
import { tracePage } from '@/lib/db-trace';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'CertiHelp · 학습 계획' };

function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
    >
      <div className="h-full rounded-full bg-indigo-600" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** One week: its question targets per subject, or the final-week goals (mocks and review). */
function WeekSummary({ week }: { week: PlanWeek }) {
  const totalTarget = week.targets.reduce((sum, t) => sum + t.questions, 0);
  const totalDone = week.targets.reduce((sum, t) => sum + Math.min(t.done, t.questions), 0);
  if (week.kind === 'final') {
    return (
      <p className="text-sm text-slate-700">
        실전 모의고사 {week.done.mocks}/{week.mockTarget}회 · 복습 {week.reviewTarget}개
      </p>
    );
  }
  return (
    <p className="text-sm text-slate-700">
      문제 {totalDone}/{totalTarget}
    </p>
  );
}

const KIND_LABEL = { study: '학습', final: '실전 대비' } as const;

async function GoalPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const goalId = parseId((await params).id);
  const today = todayInSeoul();
  const db = await getDb();
  const plan = goalId === null ? null : await buildStudyPlan(db, user.id, goalId, today);
  if (!plan) notFound();

  const current = plan.weeks.find((w) => w.current) ?? null;
  const past = plan.weeks.filter((w) => w.end < today);
  const upcoming = plan.weeks.filter((w) => w.end >= today && !w.current);
  const examId = plan.goal.examId;
  const practiceHref = examId !== null ? `/exams/${examId}/solve?mode=practice&set=daily` : null;
  const fullMockHref = examId !== null ? `/exams/${examId}/solve?mode=mock&kind=full` : null;

  return (
    <div className="space-y-8 break-keep">
      <header className="space-y-2">
        <p className="text-sm text-slate-500">
          <Link href="/" className="hover:underline">
            홈
          </Link>{' '}
          / 학습 계획
        </p>
        <h1 className="t-page text-slate-900">{plan.goal.certName} 학습 계획</h1>
        <p className="t-body text-slate-700">
          목표일 {plan.goal.targetDate.replaceAll('-', '.')} · <span className="t-num text-indigo-700">{dDayOf(plan.goal.targetDate, today)}</span>
        </p>
      </header>

      {plan.status === 'past' ? (
        <Card>
          <p className="t-body text-slate-800">{plan.message}</p>
          <div className="mt-4">
            <LinkButton href="/schedules" variant="secondary">
              시험 일정 보기
            </LinkButton>
          </div>
        </Card>
      ) : (
        <>
          <section aria-labelledby="this-week-heading" className="space-y-4">
            <SectionHeader id="this-week-heading" title="이번 주 할 일" description={current ? `${current.label} · ${KIND_LABEL[current.kind]} 주` : undefined} />
            {current ? (
              <div
                data-testid="this-week"
                className="space-y-4 rounded-2xl border-2 border-indigo-500 bg-indigo-50/50 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="t-section text-slate-900">{current.label}</p>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      current.kind === 'final' ? 'bg-rose-100 text-rose-800' : 'bg-white text-indigo-800 ring-1 ring-inset ring-indigo-200'
                    }`}
                  >
                    {KIND_LABEL[current.kind]}
                  </span>
                </div>
                {current.kind === 'study' ? (
                  <ul className="space-y-3" aria-label="과목별 이번 주 목표">
                    {current.targets.map((t) => (
                      <li key={t.subject} className="space-y-1" data-testid="week-subject-row">
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="font-medium text-slate-800">{t.subject}</span>
                          <span className="t-num text-slate-700">
                            {Math.min(t.done, t.questions)} / {t.questions}
                          </span>
                        </div>
                        <ProgressBar value={t.done} max={t.questions} label={`${t.subject} 이번 주 진행`} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-800">
                      실전 모의고사 {current.done.mocks} / {current.mockTarget}회
                    </p>
                    <ProgressBar value={current.done.mocks} max={current.mockTarget} label="이번 주 모의고사 진행" />
                    <p className="text-sm text-slate-800">복습할 문제 {current.reviewTarget}개</p>
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  {practiceHref ? (
                    <Link href={practiceHref} className={buttonClass('primary', 'md')}>
                      오늘의 연습 시작
                    </Link>
                  ) : null}
                  {fullMockHref ? (
                    <Link href={fullMockHref} className={buttonClass('secondary', 'md')}>
                      실전 모의고사
                    </Link>
                  ) : null}
                </div>
                {examId === null && (
                  <p className="text-sm text-slate-600">이 목표에는 학습 공간이 없어 문제를 풀 수 없습니다.</p>
                )}
              </div>
            ) : (
              <p className="t-body text-slate-700">이번 주 계획이 없습니다.</p>
            )}
          </section>

          <section aria-labelledby="weeks-heading" className="space-y-4">
            <SectionHeader
              id="weeks-heading"
              title="주차별 계획"
              description={`목표 문제 ${plan.target}개 중 ${plan.answered}개를 풀었고, 남은 ${plan.remaining}개를 주차에 나눴어요.`}
            />
            {past.length > 0 && (
              <details className="rounded-2xl border border-slate-200 bg-white p-4" data-testid="past-weeks">
                <summary className="cursor-pointer text-sm font-medium text-slate-700">지난 주 {past.length}개</summary>
                <ol className="mt-3 space-y-2">
                  {past.map((w) => (
                    <li key={w.index} className="text-sm text-slate-600">
                      {w.label} · <WeekSummary week={w} />
                    </li>
                  ))}
                </ol>
              </details>
            )}
            <ol className="space-y-3" data-testid="week-list">
              {[...(current ? [current] : []), ...upcoming].map((w) => (
                <li
                  key={w.index}
                  data-testid="week-row"
                  data-kind={w.kind}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white p-4 ${
                    w.kind === 'final' ? 'border-rose-200' : 'border-slate-200'
                  } ${FOCUS_RING}`}
                >
                  <div className="min-w-0 space-y-1">
                    <p className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                      {w.label}
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${w.kind === 'final' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-700'}`}>
                        {KIND_LABEL[w.kind]}
                      </span>
                    </p>
                    <WeekSummary week={w} />
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </div>
  );
}

export default tracePage('/goals/[id]/plan', GoalPlanPage);
