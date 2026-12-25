import Link from 'next/link';
import { BookOpen, Bot, CalendarDays, CircleHelp, ClipboardList, Settings } from 'lucide-react';
import {
  buildDailySet,
  dailySetDoneOn,
  getDashboardStats,
  listFavoriteCertIds,
  listGoals,
  listScheduledWithPredictions,
  listSessionsInRangeWithPredictions,
  todayInSeoul,
  type ScheduledSession,
} from '@certihelp/core';
import { getDb } from '@/lib/db';
import { getCurrentUser } from '@/lib/session';
import { getFavoriteCertIds } from '@/lib/favorites';
import { toCalSession } from '@/lib/schedule-view';
import { eventsOnDay } from '@/lib/calendar-events';
import { monthGridRange, monthKey, parseMonthParam } from '@/lib/calendar-grid';
import { closingSoon } from '@/lib/calendar-grid';
import { GoalCard, type GoalCardData } from './_components/goal-card';
import { DISCLAIMER } from './_components/schedule-ui';
import { StatsPanel } from './_components/stats-panel';
import { TodayStrip, type DailyPlanInfo } from './_components/today-strip';
import { MonthCalendar, DayAgenda, queryString } from './_components/month-calendar';
import { AgendaList } from './_components/agenda-list';
import { OnboardingCard } from './_components/onboarding-card';
import { Card, LinkButton, SectionHeader, Tabs, EmptyState, FOCUS_RING } from './_components/ui';
import { dDayOf } from '@/lib/schedule-view';
import { formatDate } from '@/lib/schedule-labels';
import { tracePage } from '@/lib/db-trace';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'CertiHelp · 대시보드' };

type Search = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const CAL_FILTERS = ['all', 'mine', 'fav'] as const;
type CalFilter = (typeof CAL_FILTERS)[number];

/** Agenda cards on the home page; the schedule page lists the rest. */
const AGENDA_LIMIT = 8;

/** Stage words after the round in a goal's label (single exams have none). */
const STAGE_SUFFIX: Partial<Record<string, string>> = { written: ' 필기', practical: ' 실기' };

/** The home page: today strip, this month's calendar, what is coming, my stats and goals, and the feature shortcuts. */
async function DashboardPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const today = todayInSeoul();
  const user = await getCurrentUser();
  const db = await getDb();
  const { year, month } = parseMonthParam(first(sp.month), today);
  // The calendar shows every session that touches the visible weeks, past ones included.
  const gridRange = monthGridRange(year, month);
  // Reads that do not depend on each other: one round-trip wave.
  const [all, goals, stats, favIds, calAll] = await Promise.all([
    listScheduledWithPredictions(db, today),
    user ? listGoals(db, user.id, today) : Promise.resolve([]),
    user ? getDashboardStats(db, user.id, today) : Promise.resolve(null),
    getFavoriteCertIds(user),
    listSessionsInRangeWithPredictions(db, today, gridRange.from, gridRange.to),
  ]);
  // Open registrations and upcoming ones, predicted rounds included (they are labelled 예상 wherever they appear).
  const open = all.filter((s) => s.regStatus === 'open').sort((a, b) => (a.regEnd ?? '').localeCompare(b.regEnd ?? '') || a.examStart.localeCompare(b.examStart));
  const soonRegistration = all
    .filter((s) => s.regStatus === 'upcoming' && s.regStart !== null)
    .sort((a, b) => (a.regStart ?? '').localeCompare(b.regStart ?? '') || a.examStart.localeCompare(b.examStart));

  const cal: CalFilter = CAL_FILTERS.includes(first(sp.cal) as CalFilter) ? (first(sp.cal) as CalFilter) : 'all';
  const dayParam = first(sp.day);
  const selectedDay = dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : monthKey(year, month) === today.slice(0, 7) ? today : null;

  // Today's practice set for the nearest goal's study space (the same goal the today strip shows).
  const dailyGoal = goals.find((g) => g.daysLeft >= 0) ?? goals[0] ?? null;
  let daily: DailyPlanInfo | null = null;
  if (user && dailyGoal && dailyGoal.examId !== null && (dailyGoal.exam?.questionCount ?? 0) > 0) {
    const [set, done] = await Promise.all([
      buildDailySet(db, user.id, dailyGoal.examId, today),
      dailySetDoneOn(db, user.id, dailyGoal.examId, today),
    ]);
    if (set.questionIds.length > 0) {
      daily = { examId: dailyGoal.examId, total: set.questionIds.length, breakdown: set.breakdown, done };
    }
  }

  const goalCertIds = new Set(goals.map((g) => g.certId));
  const favSet = new Set(favIds);
  const calSessions = calAll
    .filter((s) => cal === 'all' || (cal === 'mine' ? goalCertIds.has(s.cert.id) : favSet.has(s.cert.id)))
    .map(toCalSession);

  // Registrations closing within three days among the certifications the user follows.
  const followed = new Set([...goalCertIds, ...favSet]);
  const closing = open.filter((s) => followed.has(s.cert.id) && closingSoon(s.regEnd, today));

  const upcoming = all.filter((s) => s.regStatus !== 'ended');
  const agendaSessions: ScheduledSession[] = upcoming.slice(0, AGENDA_LIMIT * 3);

  const goalCards: GoalCardData[] = goals.map((g) => ({
    id: g.id,
    status: g.status,
    targetDate: g.targetDate,
    daysLeftLabel: dDayOf(g.targetDate, today),
    certName: g.cert.name,
    // The stage is named when it is not a single exam (필기 / 실기), so the written and practical goals of one round differ.
    sessionLabel: g.session
      ? `${g.session.year}년 ${g.session.round}회${STAGE_SUFFIX[g.session.stage] ?? ''}`
      : g.predicted
        ? `${g.predicted.year}년 ${g.predicted.round}회${STAGE_SUFFIX[g.predicted.stage] ?? ''} (예상)`
        : null,
    predicted: g.predicted !== null,
    dateChangeNotice: g.dateChangeNotice
      ? { from: formatDate(g.dateChangeNotice.from), to: formatDate(g.dateChangeNotice.to) }
      : null,
    examId: g.exam ? g.examId : null,
    examName: g.exam?.name ?? null,
    questionCount: g.exam?.questionCount ?? 0,
    answered: g.progress.answered,
    target: g.progress.target,
    bankShort: g.progress.bankShort,
    stage: g.stage,
    nextStageGoalId: g.nextStageGoalId,
  }));

  const dayEvents = selectedDay ? eventsOnDay(calSessions, selectedDay) : [];
  const calQuery = { cal: cal === 'all' ? undefined : cal };
  const base = '/';
  const tabHref = (f: CalFilter) => `${base}${queryString({ month: monthKey(year, month), day: selectedDay ?? undefined, cal: f === 'all' ? undefined : f })}`;

  return (
    <div className="space-y-10 break-keep">
      <header className="space-y-2">
        {user ? (
          <>
            <h1 className="t-page text-slate-900">{user.name}님, 오늘도 준비 시작해 볼까요?</h1>
            <p className="t-body text-slate-600">D-day와 이번 주 할 일을 먼저 확인하세요.</p>
          </>
        ) : (
          <>
            <h1 className="t-page text-slate-900">시험 일정과 D-day를 한 곳에서</h1>
            <p className="t-body text-slate-600">접수 기간과 시험일을 달력으로 보고, 목표 시험까지 남은 날을 확인하세요.</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <LinkButton href="/sign-up">회원가입</LinkButton>
              <LinkButton href="/schedules" variant="secondary">
                일정 보기
              </LinkButton>
            </div>
          </>
        )}
      </header>

      <section aria-labelledby="today-heading" className="space-y-3">
        <h2 id="today-heading" className="sr-only">
          오늘 한눈에 보기
        </h2>
        <TodayStrip
          today={today}
          signedIn={user !== null}
          goals={goals}
          openSessions={open}
          soonSessions={soonRegistration}
          closingSessions={closing}
          wrongCount={stats?.wrongCount ?? 0}
          wrongExamId={stats?.wrongByExam[0]?.examId ?? null}
          daily={daily}
        />
      </section>

      <section aria-labelledby="calendar-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <SectionHeader id="calendar-heading" title="이번 달 일정" description="날짜를 누르면 그날의 일정이 아래에 보입니다." />
          <Tabs
            label="일정 필터"
            items={[
              { href: tabHref('all'), label: '전체', active: cal === 'all' },
              { href: tabHref('mine'), label: '내 시험만', active: cal === 'mine' },
              { href: tabHref('fav'), label: '관심 자격증', active: cal === 'fav' },
            ]}
          />
        </div>
        {cal === 'mine' && !user && <p className="t-meta">목표 시험을 등록하면 내 시험만 골라 볼 수 있어요.</p>}
        <Card as="section" padded={false} className="p-3 md:p-4">
          <MonthCalendar
            year={year}
            month={month}
            today={today}
            sessions={calSessions}
            basePath={base}
            query={calQuery}
            selectedDay={selectedDay}
          />
          <div className="mt-4 border-t border-slate-200 pt-4">
            <DayAgenda date={selectedDay} events={dayEvents} today={today} />
          </div>
        </Card>
      </section>

      <section aria-labelledby="agenda-heading" className="space-y-4">
        <SectionHeader
          id="agenda-heading"
          title="다가오는 일정"
          description="접수 시작과 마감, 시험일이 가까운 순서로 묶었습니다."
          action={
            <Link href="/schedules?view=list" className={`whitespace-nowrap rounded text-[14px] font-medium text-indigo-700 hover:underline ${FOCUS_RING}`}>
              전체 일정 보기
            </Link>
          }
        />
        <AgendaList
          sessions={agendaSessions.slice(0, AGENDA_LIMIT)}
          today={today}
          favoriteIds={favSet}
          signedIn={user !== null}
          emptyText="예정된 일정이 아직 없습니다. 공식 공고가 확인되면 일정이 등록됩니다."
        />
      </section>

      <section aria-labelledby="stats-heading" className="space-y-4">
        <SectionHeader
          id="stats-heading"
          title="내 학습"
          description={user ? '최근 7일 기록과 취약 과목을 보여 드려요.' : '로그인하면 학습 기록이 여기에 쌓입니다.'}
        />
        {user && stats ? (
          <Card>
            <StatsPanel stats={stats} today={today} />
          </Card>
        ) : (
          <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5">
            <div aria-hidden="true" className="pointer-events-none select-none blur-[2px]">
              <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {['최근 7일 푼 문제', '최근 7일 정답률', '오답노트 남은 문제', '전체 문제 수'].map((label) => (
                  <div key={label} className="rounded-xl border border-slate-200 p-3">
                    <dt className="t-meta">{label}</dt>
                    <dd className="t-num mt-1 text-[22px] text-slate-900">00</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-5 flex h-28 items-end gap-2 rounded-xl bg-slate-50 p-3">
                {[40, 70, 30, 90, 60, 20, 50].map((h, i) => (
                  <div key={i} className="flex-1 rounded-t-md bg-indigo-200" style={{ height: `${h}%` }} />
                ))}
              </div>
            </div>
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white/70 p-4 text-center">
              <p className="t-section text-slate-900">로그인하면 내 학습 기록이 여기에 쌓입니다</p>
              <p className="t-meta">위 그래프는 예시입니다.</p>
              <LinkButton href="/sign-up">회원가입하고 학습 기록 보기</LinkButton>
            </div>
          </div>
        )}
      </section>

      {user && (
        <section aria-labelledby="goals-heading" className="space-y-4">
          <SectionHeader id="goals-heading" title="내 목표 시험" description="목표 시험까지 남은 날과 연결된 학습 공간입니다." />
          {goalCards.length === 0 ? (
            <EmptyState
              title="아직 목표 시험이 없습니다."
              description="시험 일정에서 회차를 고르고 '이 시험 준비하기'를 눌러 보세요."
              action={<LinkButton href="/schedules">시험 일정 보기</LinkButton>}
            />
          ) : (
            <ul className="grid gap-4 md:grid-cols-2">
              {goalCards.map((g) => (
                <li key={g.id}>
                  <GoalCard goal={g} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section aria-labelledby="features-heading" className="space-y-4">
        <SectionHeader id="features-heading" title="기능 바로가기" />
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Feature href="/schedules" icon={CalendarDays} title="시험 일정" desc="접수 기간과 시험일" />
          <Feature href="/study" icon={BookOpen} title="내 학습 공간" desc="문제은행·모의고사" requiresLogin={!user} />
          <Feature href="/study" icon={ClipboardList} title="오답노트" desc="틀린 문제 다시 풀기" requiresLogin={!user} />
          <Feature href="/guide#mcp" icon={Bot} title="AI 연결" desc="Claude 등에서 문제 만들기" />
          <Feature href="/guide" icon={CircleHelp} title="사용 안내" desc="기능별 사용법" />
          <Feature href="/settings" icon={Settings} title="설정" desc="계정·캘린더 구독" requiresLogin={!user} />
        </ul>
      </section>

      <OnboardingCard />

      <p className="t-meta border-t border-slate-200 pt-5">{DISCLAIMER}</p>
    </div>
  );
}

function Feature({
  href,
  icon: Icon,
  title,
  desc,
  requiresLogin = false,
}: {
  href: string;
  icon: typeof CalendarDays;
  title: string;
  desc: string;
  requiresLogin?: boolean;
}) {
  // Signed-out visitors are sent to sign-in first (the page gate); the label says so.
  return (
    <li>
      <Link
        href={href}
        className={`flex h-full flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-indigo-300 hover:shadow-md ${FOCUS_RING}`}
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-indigo-50 text-indigo-700">
          <Icon aria-hidden="true" className="h-[18px] w-[18px]" />
        </span>
        <span className="block text-[15px] font-semibold text-slate-900 whitespace-nowrap">
          {title}
          {requiresLogin && <span className="ml-1 text-xs font-normal text-slate-500">(로그인)</span>}
        </span>
        <span className="t-meta">{desc}</span>
      </Link>
    </li>
  );
}

export default tracePage('/', DashboardPage);
