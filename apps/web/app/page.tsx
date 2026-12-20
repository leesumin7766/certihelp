import Link from 'next/link';
import {
  getDashboardStats,
  listGoals,
  listOpenForRegistration,
  listUpcomingRegistration,
  todayInSeoul,
  type ScheduledSession,
} from '@certihelp/core';
import { getDb } from '@/lib/db';
import { getCurrentUser } from '@/lib/session';
import { dDayOf } from '@/lib/schedule-view';
import { GoalCard, type GoalCardData } from './_components/goal-card';
import { DISCLAIMER, SessionCard } from './_components/schedule-ui';
import { StatsPanel } from './_components/stats-panel';

export const dynamic = 'force-dynamic';

/** Cards shown per section on the dashboard; the schedule page lists the rest. */
const SECTION_LIMIT = 6;

const EMPTY_SCHEDULE_HINT = '공식 공고가 확인되면 일정이 등록됩니다.';

const LINK_BUTTON =
  'inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium whitespace-nowrap';
const PRIMARY = `${LINK_BUTTON} bg-indigo-600 text-white hover:bg-indigo-700`;
const SECONDARY = `${LINK_BUTTON} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;

/** The public dashboard. Schedule sections are visible to everyone; the personal sections appear when signed in. */
export default async function DashboardPage() {
  const today = todayInSeoul();
  const user = await getCurrentUser();
  const db = await getDb();
  const [open, soon, goals, stats] = await Promise.all([
    listOpenForRegistration(db, today),
    listUpcomingRegistration(db, today, 30),
    user ? listGoals(db, user.id, today) : Promise.resolve([]),
    user ? getDashboardStats(db, user.id, today) : Promise.resolve(null),
  ]);

  const goalCards: GoalCardData[] = goals.map((g) => ({
    id: g.id,
    status: g.status,
    targetDate: g.targetDate,
    daysLeftLabel: dDayOf(g.targetDate, today),
    certName: g.cert.name,
    sessionLabel: g.session ? `${g.session.year}년 ${g.session.round}회` : null,
    examId: g.exam ? g.examId : null,
    examName: g.exam?.name ?? null,
    questionCount: g.exam?.questionCount ?? 0,
  }));

  return (
    <div className="space-y-10 break-keep">
      <section aria-labelledby="intro-heading" className="space-y-2">
        <h1 id="intro-heading" className="text-2xl font-bold text-slate-900">
          {user ? `${user.name}님, 오늘도 시험 준비 시작해 볼까요?` : 'CertiHelp 대시보드'}
        </h1>
        <p className="text-sm text-slate-600">
          시험 일정과 접수 기간을 한눈에 보고, 목표 시험의 D-day와 학습 기록을 관리하세요. 로그인하지 않아도 일정은 볼 수
          있습니다.
        </p>
      </section>

      <ScheduleSection
        id="open-heading"
        title="지금 접수 중인 시험"
        description="접수 마감이 가까운 순서입니다."
        sessions={open}
        today={today}
        emptyText={`현재 접수 중인 시험이 없습니다. ${EMPTY_SCHEDULE_HINT}`}
        moreHref="/schedules?status=open"
      />

      <ScheduleSection
        id="soon-heading"
        title="곧 접수 시작하는 시험"
        description="30일 안에 접수가 시작되는 시험입니다."
        sessions={soon}
        today={today}
        emptyText={`30일 안에 접수가 시작되는 시험이 없습니다. ${EMPTY_SCHEDULE_HINT}`}
        moreHref="/schedules?status=upcoming"
      />

      <section aria-labelledby="dday-heading" className="space-y-4">
        <div>
          <h2 id="dday-heading" className="text-lg font-semibold text-slate-900">
            내 시험 D-day
          </h2>
          <p className="text-sm text-slate-600">목표 시험까지 남은 날과 연결된 학습 공간입니다.</p>
        </div>
        {!user ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6">
            <p className="text-slate-800">목표 시험을 등록하면 D-day와 학습 계획을 보여드려요.</p>
            <p className="mt-1 text-sm text-slate-600">시험 일정에서 자격증을 고르고 &apos;이 시험 준비하기&apos;를 누르면 됩니다.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/sign-up" className={PRIMARY}>
                회원가입하고 시작하기
              </Link>
              <Link href="/schedules" className={SECONDARY}>
                시험 일정 보기
              </Link>
            </div>
          </div>
        ) : goalCards.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6">
            <p className="text-slate-800">아직 목표 시험이 없습니다.</p>
            <p className="mt-1 text-sm text-slate-600">시험 일정에서 응시할 회차를 고르고 &apos;이 시험 준비하기&apos;를 눌러 보세요.</p>
            <div className="mt-4">
              <Link href="/schedules" className={PRIMARY}>
                시험 일정 보기
              </Link>
            </div>
          </div>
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

      <section aria-labelledby="stats-heading" className="space-y-4">
        <div>
          <h2 id="stats-heading" className="text-lg font-semibold text-slate-900">
            내 학습 통계
          </h2>
          <p className="text-sm text-slate-600">최근 7일 기록과 취약 과목을 보여 드려요.</p>
        </div>
        {user && stats ? (
          <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
            <StatsPanel stats={stats} today={today} />
          </div>
        ) : (
          <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
            <div aria-hidden="true" className="pointer-events-none select-none blur-sm">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {['최근 7일 푼 문제', '최근 7일 정답률', '오답노트 남은 문제', '전체 문제 수'].map((label) => (
                  <div key={label} className="rounded-md border border-slate-200 p-3">
                    <dt className="text-xs text-slate-600">{label}</dt>
                    <dd className="mt-1 text-xl font-bold text-slate-900">00</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-5 flex h-28 items-end gap-2 rounded-md bg-slate-50 p-3">
                {[40, 70, 30, 90, 60, 20, 50].map((h, i) => (
                  <div key={i} className="flex-1 rounded-t bg-indigo-200" style={{ height: `${h}%` }} />
                ))}
              </div>
            </div>
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white/60 p-4 text-center">
              <p className="font-medium text-slate-900">로그인하면 내 학습 기록이 여기에 쌓입니다</p>
              <p className="text-sm text-slate-600">위 그래프는 예시입니다.</p>
              <Link href="/sign-up" className={PRIMARY}>
                회원가입하고 학습 기록 보기
              </Link>
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="howto-heading" className="space-y-4">
        <div>
          <h2 id="howto-heading" className="text-lg font-semibold text-slate-900">
            이렇게 사용하세요
          </h2>
          <p className="text-sm text-slate-600">세 단계면 문제 풀이와 복습까지 끝납니다.</p>
        </div>
        <ol className="grid gap-4 md:grid-cols-3">
          <Step
            n={1}
            title="시험 고르기"
            body="시험 일정에서 자격증과 회차를 고르고 목표 시험으로 등록하세요. 학습 공간이 과목과 시간에 맞춰 함께 만들어집니다."
            cta={{ href: '/schedules', label: '시험 일정 보기' }}
          />
          <Step
            n={2}
            title="문제 만들기"
            body="AI(Claude 등)를 연결해 문제를 만들거나, 문제 JSON을 직접 붙여넣거나, 설정에서 내 API 키로 생성할 수 있습니다."
            cta={{ href: '/guide', label: '연결 방법 보기' }}
          />
          <Step
            n={3}
            title="풀고 복습하기"
            body="연습 모드로 바로 확인하고, 모의고사로 시간을 재고, 틀린 문제는 오답노트에서 다시 풀어 보세요."
            cta={user ? { href: '/study', label: '내 학습 공간 열기' } : { href: '/sign-up', label: '회원가입하고 시작' }}
          />
        </ol>
      </section>

      <section aria-labelledby="features-heading" className="space-y-4">
        <h2 id="features-heading" className="text-lg font-semibold text-slate-900">
          기능 바로가기
        </h2>
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Feature href="/schedules" title="시험 일정" desc="접수 기간과 시험일 확인" />
          <Feature href="/study" title="내 학습 공간" desc="문제은행·모의고사·요약본" requiresLogin={!user} />
          <Feature href="/study" title="오답노트" desc="학습 공간에서 틀린 문제 다시 풀기" requiresLogin={!user} />
          <Feature href="/guide" title="사용 안내" desc="기능별 사용법과 AI 연결" />
          <Feature href="/guide#mcp" title="AI 연결(MCP)" desc="Claude 등에서 문제 만들기" />
          <Feature href="/settings" title="설정" desc="계정과 API 키" requiresLogin={!user} />
        </ul>
      </section>

      <p className="rounded-md bg-amber-50 p-4 text-sm text-amber-900">{DISCLAIMER}</p>
    </div>
  );
}

function ScheduleSection({
  id,
  title,
  description,
  sessions,
  today,
  emptyText,
  moreHref,
}: {
  id: string;
  title: string;
  description: string;
  sessions: ScheduledSession[];
  today: string;
  emptyText: string;
  moreHref: string;
}) {
  const shown = sessions.slice(0, SECTION_LIMIT);
  return (
    <section aria-labelledby={id} className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id={id} className="text-lg font-semibold text-slate-900">
            {title}
          </h2>
          <p className="text-sm text-slate-600">{description}</p>
        </div>
        {sessions.length > 0 && (
          <Link href={moreHref} className="whitespace-nowrap text-sm font-medium text-indigo-700 hover:underline">
            전체 보기 ({sessions.length})
          </Link>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">{emptyText}</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {shown.map((s) => (
            <li key={s.id}>
              <SessionCard session={s} today={today} prepareHref={`/certs/${s.cert.slug}?session=${s.id}#prepare`} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Step({
  n,
  title,
  body,
  cta,
}: {
  n: number;
  title: string;
  body: string;
  cta: { href: string; label: string };
}) {
  return (
    <li className="flex h-full flex-col gap-3 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white">
        {n}
      </span>
      <h3 className="font-semibold text-slate-900">{title}</h3>
      <p className="text-sm text-slate-700">{body}</p>
      <Link href={cta.href} className="mt-auto text-sm font-medium text-indigo-700 hover:underline">
        {cta.label} →
      </Link>
    </li>
  );
}

function Feature({
  href,
  title,
  desc,
  requiresLogin = false,
}: {
  href: string;
  title: string;
  desc: string;
  requiresLogin?: boolean;
}) {
  // Signed-out visitors are sent to sign-in first (the page gate); the label says so.
  return (
    <li>
      <Link
        href={href}
        className="block h-full rounded-lg border border-slate-200 bg-white p-4 shadow-sm hover:border-indigo-300 hover:shadow"
      >
        <span className="block font-semibold text-slate-900 whitespace-nowrap">
          {title}
          {requiresLogin && <span className="ml-1 text-xs font-normal text-slate-500">(로그인)</span>}
        </span>
        <span className="mt-1 block text-xs text-slate-600">{desc}</span>
      </Link>
    </li>
  );
}
