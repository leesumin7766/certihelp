import Link from 'next/link';
import { BellRing, CalendarRange, CheckCircle2, Target } from 'lucide-react';
import type { GoalView, ScheduledSession } from '@certihelp/core';
import { diffDays } from '@/lib/calendar-grid';
import { formatDate, prepareHrefFor, sessionLabel } from '@/lib/schedule-labels';
import { dDayOf, registrationCountdown } from '@/lib/schedule-view';
import { EVENT_STYLE } from '@/lib/event-style';
import { buttonClass, FOCUS_RING } from './ui';

/** Today's practice set of the nearest goal's study space, computed by the page (see buildDailySet). */
export interface DailyPlanInfo {
  examId: number;
  /** Questions in today's set. */
  total: number;
  breakdown: { review: number; weak: number; fresh: number; other: number };
  /** A daily set was finished today. */
  done: boolean;
}

/** Progress ring: an SVG circle with the percentage written in it, so the value is also text. */
export function ProgressRing({ value, label }: { value: number; label: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const r = 20;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex h-14 w-14 shrink-0 items-center justify-center" role="img" aria-label={`${label} ${pct}%`}>
      <svg viewBox="0 0 48 48" className="h-14 w-14 -rotate-90" aria-hidden="true">
        <circle cx="24" cy="24" r={r} fill="none" strokeWidth="5" className="stroke-slate-200" />
        <circle
          cx="24"
          cy="24"
          r={r}
          fill="none"
          strokeWidth="5"
          strokeLinecap="round"
          className="stroke-indigo-600"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
        />
      </svg>
      <span className="t-num absolute text-[12px] text-slate-900">{pct}%</span>
    </span>
  );
}

const CARD = 'flex min-h-[168px] min-w-[15.5rem] snap-start flex-col gap-3 rounded-2xl border p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] md:min-w-0';
const TITLE = 'flex items-center gap-1.5 text-[13px] font-semibold text-slate-600';

/**
 * The strip at the top of the home page. Signed in: my nearest goal (D-day and practice progress), registrations
 * closing within three days, today's question quota, and wrong answers to review. Signed out: the next open registration.
 * A horizontal scroller on phones, a row of cards on wide screens.
 */
export function TodayStrip({
  today,
  signedIn,
  goals,
  openSessions,
  soonSessions = [],
  closingSessions,
  wrongCount,
  wrongExamId,
  daily = null,
}: {
  today: string;
  signedIn: boolean;
  goals: GoalView[];
  openSessions: ScheduledSession[];
  /** Registrations that open soon (official or predicted), used when nothing is open right now. */
  soonSessions?: ScheduledSession[];
  closingSessions: ScheduledSession[];
  wrongCount: number;
  wrongExamId: number | null;
  /** Today's practice set for the nearest goal's study space, or null when there is no study space or no questions. */
  daily?: DailyPlanInfo | null;
}) {
  if (!signedIn) {
    const next = openSessions[0] ?? null;
    const soon = next ? null : (soonSessions[0] ?? null);
    return (
      <div data-testid="today-strip" className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-2 md:gap-4 md:overflow-visible md:px-0">
        <section aria-labelledby="strip-next-open" className={`${CARD} ${next || !soon ? 'border-emerald-200' : 'border-sky-200'} bg-white`} data-testid="strip-open">
          <p className={TITLE}>
            <span className={`h-2 w-2 rounded-full ${next ? EVENT_STYLE.reg.dot : 'bg-sky-500'}`} aria-hidden="true" />
            <span id="strip-next-open">{next || !soon ? '지금 접수 중인 시험' : '곧 접수 시작'}</span>
          </p>
          {next ? (
            <>
              <p className="t-section text-slate-900">{next.cert.name}</p>
              <p className="t-meta">{sessionLabel(next)} · 접수 {formatDate(next.regEnd)}까지{next.predicted ? ' · 예상' : ''}</p>
              <p className="t-num text-[15px] text-emerald-700">{registrationCountdown(next, today) ?? '접수 중'}</p>
              <div className="mt-auto flex flex-wrap gap-2 pt-1">
                <Link href={prepareHrefFor(next)} className={buttonClass('primary', 'sm')}>
                  {next.predicted ? '이 회차로 준비하기' : '이 시험 준비하기'}
                </Link>
              </div>
            </>
          ) : soon ? (
            <>
              <p className="t-section text-slate-900">{soon.cert.name}</p>
              <p className="t-meta">
                {sessionLabel(soon)} · 접수 {formatDate(soon.regStart)}부터{soon.predicted ? ' · 예상' : ''}
              </p>
              <p className="t-num text-[15px] text-sky-700">{registrationCountdown(soon, today) ?? '접수 예정'}</p>
              <div className="mt-auto flex flex-wrap gap-2 pt-1">
                <Link href={prepareHrefFor(soon)} className={buttonClass('primary', 'sm')}>
                  {soon.predicted ? '이 회차로 준비하기' : '이 시험 준비하기'}
                </Link>
              </div>
            </>
          ) : (
            <>
              <p className="t-body text-slate-700">현재 접수 중인 시험이 없습니다.</p>
              <p className="t-meta">공식 공고가 확인되면 일정이 등록됩니다.</p>
              <div className="mt-auto pt-1">
                <Link href="/schedules" className={buttonClass('secondary', 'sm')}>
                  시험 일정 보기
                </Link>
              </div>
            </>
          )}
        </section>
        <section aria-labelledby="strip-start" className={`${CARD} border-slate-200 bg-white`}>
          <p className={TITLE}>
            <CalendarRange aria-hidden="true" className="h-4 w-4" />
            <span id="strip-start">처음이라면</span>
          </p>
          <p className="t-section text-slate-900">회원가입하면 목표 시험과 D-day를 저장할 수 있어요</p>
          <p className="t-meta">관심 자격증, 학습 기록, 캘린더 구독도 함께 쓸 수 있습니다.</p>
          <div className="mt-auto flex flex-wrap gap-2 pt-1">
            <Link href="/sign-up" className={buttonClass('primary', 'sm')}>
              회원가입
            </Link>
            <Link href="/schedules" className={buttonClass('secondary', 'sm')}>
              일정 보기
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const goal = goals.find((g) => g.daysLeft >= 0) ?? goals[0] ?? null;
  const questionCount = goal?.exam?.questionCount ?? 0;
  const answered = goal?.answeredCount ?? 0;
  // Progress is measured against the goal's target (3× the certification's questions), not the bank.
  const target = goal?.progress.target ?? 0;
  const toTarget = Math.max(0, target - answered);
  const progressPct = (goal?.progress.ratio ?? 0) * 100;
  const dailyForGoal = goal && goal.examId !== null && daily && daily.examId === goal.examId ? daily : null;
  const practiceHref = goal && goal.examId !== null ? `/exams/${goal.examId}/solve?mode=practice&set=daily` : '/study';

  return (
    <div data-testid="today-strip" className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-2 md:gap-4 md:overflow-visible md:px-0 xl:grid-cols-4">
      {/* (a) nearest goal */}
      <section aria-labelledby="strip-goal" className={`${CARD} border-slate-200 bg-white`} data-testid="strip-goal">
        <p className={TITLE}>
          <Target aria-hidden="true" className="h-4 w-4 text-indigo-600" />
          <span id="strip-goal">내 목표 시험</span>
        </p>
        {goal ? (
          <div className="flex items-center gap-4">
            <div className="min-w-0 flex-1">
              <p className="t-num text-[34px] leading-none text-indigo-700" data-testid="strip-goal-dday">
                {goal.predicted ? `예상 ${dDayOf(goal.targetDate, today)}` : dDayOf(goal.targetDate, today)}
              </p>
              <p className="t-body mt-2 truncate font-semibold text-slate-900">{goal.cert.name}</p>
              <p className="t-meta">
                {goal.session
                  ? sessionLabel(goal.session)
                  : goal.predicted
                    ? `${goal.predicted.year}년 ${goal.predicted.round}회 예상`
                    : '목표 날짜'}{' '}
                · {formatDate(goal.targetDate)}
              </p>
            </div>
            <ProgressRing value={progressPct} label="문제 풀이 진행률" />
          </div>
        ) : (
          <p className="t-body text-slate-700">아직 목표 시험이 없습니다.</p>
        )}
        {goal && (
          <div className="space-y-1">
            <p className="t-num text-[15px] text-slate-800" data-testid="strip-goal-progress">
              푼 문제 {answered} / 목표 {target}
            </p>
            {goal.progress.bankShort && goal.examId !== null && (
              <p className="t-meta">
                <Link href={`/exams/${goal.examId}`} className="text-indigo-700 underline-offset-2 hover:underline">
                  문제를 더 추가하면 실전처럼 연습할 수 있어요
                </Link>
              </p>
            )}
          </div>
        )}
        <div className="mt-auto pt-1">
          {goal ? (
            goal.examId !== null ? (
              <Link href={`/exams/${goal.examId}`} className={buttonClass('secondary', 'sm')}>
                학습 공간 열기
              </Link>
            ) : (
              <Link href="/schedules" className={buttonClass('secondary', 'sm')}>
                시험 일정 보기
              </Link>
            )
          ) : (
            <Link href="/schedules" className={buttonClass('primary', 'sm')}>
              시험 일정에서 고르기
            </Link>
          )}
        </div>
      </section>

      {/* (b) closing soon */}
      <section
        aria-labelledby="strip-closing"
        className={`${CARD} ${closingSessions.length > 0 ? 'border-rose-200 bg-rose-50/60' : 'border-slate-200 bg-white'}`}
        data-testid="strip-closing"
      >
        <p className={`${TITLE} ${closingSessions.length > 0 ? 'text-rose-700' : ''}`}>
          <BellRing aria-hidden="true" className="h-4 w-4" />
          <span id="strip-closing">마감 임박</span>
        </p>
        {closingSessions.length > 0 ? (
          <ul className="space-y-2">
            {closingSessions.slice(0, 2).map((s) => (
              <li key={s.key} className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-[15px] font-medium text-slate-900">
                  {s.cert.name}
                  {s.predicted && <span className="ml-1.5 text-xs font-normal text-slate-600">(예상)</span>}
                </span>
                <span className="t-num shrink-0 whitespace-nowrap text-[14px] text-rose-700">
                  {diffDays(today, s.regEnd!) === 0 ? '오늘 마감' : `D-${diffDays(today, s.regEnd!)} 마감`}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="t-body text-slate-700">3일 안에 마감되는 접수가 없어요.</p>
        )}
        <div className="mt-auto pt-1">
          <Link href="/schedules?status=open" className={buttonClass(closingSessions.length > 0 ? 'primary' : 'secondary', 'sm', closingSessions.length > 0 ? '!bg-rose-600 hover:!bg-rose-700' : '')}>
            접수 중 시험 보기
          </Link>
        </div>
      </section>

      {/* (c) today's practice set */}
      <section aria-labelledby="strip-today" className={`${CARD} border-slate-200 bg-white`} data-testid="strip-today">
        <p className={TITLE}>
          <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-emerald-600" />
          <span id="strip-today">오늘 할 일</span>
        </p>
        {goal && goal.exam ? (
          questionCount === 0 ? (
            <>
              <p className="t-body text-slate-800">학습 공간에 문제를 추가하면 오늘의 연습 세트를 만들어 드려요.</p>
              <div className="mt-auto pt-1">
                <Link href={`/exams/${goal.examId}`} className={buttonClass('primary', 'sm')}>
                  문제 추가하러 가기
                </Link>
              </div>
            </>
          ) : dailyForGoal && dailyForGoal.done ? (
            <>
              <p className="text-[15px] font-semibold text-emerald-700" data-testid="strip-daily-done">오늘의 연습 완료 ✓</p>
              <p className="t-meta">내일 복습할 문제가 다시 모여요. 더 풀고 싶다면 한 세트 더 풀 수 있어요.</p>
              <div className="mt-auto flex flex-wrap gap-3 pt-1 text-sm">
                <Link href={practiceHref} data-testid="strip-daily-more" className="font-medium text-indigo-700 underline-offset-2 hover:underline">
                  한 세트 더
                </Link>
                <Link href={`/goals/${goal.id}/plan`} className="font-medium text-slate-700 underline-offset-2 hover:underline">
                  학습 계획 보기
                </Link>
              </div>
            </>
          ) : dailyForGoal ? (
            <>
              <p className="text-[15px] text-slate-800">
                <span className="t-num text-[22px] text-slate-900" data-testid="strip-quota">오늘의 연습 {dailyForGoal.total}문제</span>
              </p>
              <dl className="grid grid-cols-3 gap-2" data-testid="strip-daily-breakdown">
                {[
                  { key: 'review', label: '복습', value: dailyForGoal.breakdown.review, tone: 'bg-amber-50 text-amber-900' },
                  { key: 'weak', label: '취약 과목', value: dailyForGoal.breakdown.weak, tone: 'bg-rose-50 text-rose-900' },
                  { key: 'fresh', label: '새 문제', value: dailyForGoal.breakdown.fresh, tone: 'bg-sky-50 text-sky-900' },
                ].map((t) => (
                  <div key={t.key} className={`rounded-xl px-2 py-2 ${t.tone}`}>
                    <dt className="whitespace-nowrap text-[11px] font-medium">{t.label}</dt>
                    <dd className="t-num text-[18px] leading-tight" data-testid={`daily-count-${t.key}`}>
                      {t.value}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="mt-auto flex flex-wrap gap-2 pt-1">
                <Link href={practiceHref} data-testid="strip-daily-start" className={buttonClass('primary', 'sm')}>
                  오늘의 연습 시작
                </Link>
                <Link href={`/goals/${goal.id}/plan`} className="self-center text-sm font-medium text-slate-700 underline-offset-2 hover:underline">
                  학습 계획
                </Link>
              </div>
            </>
          ) : (
            <>
              <p className="t-body text-slate-800">목표까지 {toTarget}문제 남았어요.</p>
              <div className="mt-auto flex flex-wrap gap-2 pt-1">
                <Link href={practiceHref} className={buttonClass('primary', 'sm')}>
                  연습 시작하기
                </Link>
              </div>
            </>
          )
        ) : (
          <>
            <p className="t-body text-slate-700">목표 시험을 등록하면 오늘의 연습 세트를 알려 드려요.</p>
            <div className="mt-auto pt-1">
              <Link href="/study" className={buttonClass('secondary', 'sm')}>
                내 학습 공간
              </Link>
            </div>
          </>
        )}
      </section>

      {/* (d) wrong answers */}
      <section aria-labelledby="strip-wrong" className={`${CARD} border-slate-200 bg-white`} data-testid="strip-wrong">
        <p className={TITLE}>
          <span id="strip-wrong">오답노트</span>
        </p>
        {wrongCount > 0 ? (
          <>
            <p className="text-[15px] text-slate-800">
              <span className="t-num text-[22px] text-slate-900">{wrongCount}개</span> 다시 풀면 실력이 올라요
            </p>
            <div className="mt-auto pt-1">
              {wrongExamId !== null ? (
                <Link href={`/exams/${wrongExamId}/wrong`} className={buttonClass('primary', 'sm')}>
                  오답 다시 풀기
                </Link>
              ) : null}
            </div>
          </>
        ) : (
          <>
            <p className="t-body text-slate-700">지금은 남은 오답이 없습니다.</p>
            <p className="t-meta">틀린 문제는 자동으로 여기에 모여요.</p>
          </>
        )}
      </section>
    </div>
  );
}

