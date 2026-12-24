import Link from 'next/link';
import { Search } from 'lucide-react';
import {
  listCertifications,
  listGoals,
  listPastSessions,
  listScheduledWithPredictions,
  listSessionsInRangeWithPredictions,
  REG_STATUSES,
  todayInSeoul,
  type RegStatus,
  type ScheduledSession,
} from '@certihelp/core';
import { getDb } from '@/lib/db';
import { getCurrentUser } from '@/lib/session';
import { getFavoriteCertIds } from '@/lib/favorites';
import { REG_STATUS_LABEL, extraRegLabel, formatDate, prepareHrefFor, registrationPeriod, sessionLabel } from '@/lib/schedule-labels';
import { dDayOf, registrationCountdown, toCalSession } from '@/lib/schedule-view';
import { eventsOnDay } from '@/lib/calendar-events';
import { monthGridRange, monthKey, parseMonthParam, closingSoon } from '@/lib/calendar-grid';
import { DISCLAIMER, PredictedBadge, RegBadge, SessionCard, SourceLine } from '../_components/schedule-ui';
import { FavoriteButton } from '../_components/favorite-button';
import { MonthCalendar, DayAgenda, queryString } from '../_components/month-calendar';
import { buttonClass, Card, EmptyState, FOCUS_RING, Tabs } from '../_components/ui';
import { PREDICTED_BORDER_CLASS } from '@/lib/event-style';
import { tracePage } from '@/lib/db-trace';

export const dynamic = 'force-dynamic';

export const metadata = { title: '시험 일정 · CertiHelp' };

type Search = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const many = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

const STATUS_CHIPS: { value: RegStatus | 'all'; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: 'open', label: REG_STATUS_LABEL.open },
  { value: 'upcoming', label: REG_STATUS_LABEL.upcoming },
  { value: 'closed', label: REG_STATUS_LABEL.closed },
];

/**
 * Schedule page. 목록: filter chips (접수 상태, 자격증 multi-select, 관심만, 예상 포함, 지난 일정, search), a table on wide
 * screens and cards on phones; 지난 일정 lists the past rounds below. 달력: the month grid with the same filters as the home
 * page. Every choice is in the URL.
 */
async function SchedulesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const view = first(sp.view) === 'calendar' ? 'calendar' : 'list';
  const today = todayInSeoul();
  const user = await getCurrentUser();
  const db = await getDb();
  const { year, month } = parseMonthParam(first(sp.month), today);
  // The calendar shows every session that touches the visible weeks, past ones included.
  const gridRange = monthGridRange(year, month);
  const statusParam = first(sp.status);
  const status: RegStatus | 'all' = (REG_STATUSES as readonly string[]).includes(statusParam ?? '') ? (statusParam as RegStatus) : 'all';
  const withPast = first(sp.past) === '1';
  // Every read of the page is independent of the others (the calendar, the goals of "내 시험만", the past rounds
  // when they are listed): one round-trip wave.
  const [certs, all, favIds, goals, calAll, pastAll] = await Promise.all([
    listCertifications(db),
    listScheduledWithPredictions(db, today),
    getFavoriteCertIds(user),
    user ? listGoals(db, user.id, today) : Promise.resolve([]),
    listSessionsInRangeWithPredictions(db, today, gridRange.from, gridRange.to),
    withPast && (status === 'all' || status === 'ended') ? listPastSessions(db, today) : Promise.resolve([]),
  ]);
  const favSet = new Set(favIds);

  // ---- list filters ----
  const certSlugs = new Set(certs.map((c) => c.slug));
  const selectedCerts = many(sp.cert).filter((s) => certSlugs.has(s));
  const onlyFav = first(sp.fav) === '1';
  // Predicted rounds are on by default; ?pred=0 hides them. Past rounds are off by default; ?past=1 shows them.
  const withPredicted = first(sp.pred) !== '0';
  const q = (first(sp.q) ?? '').trim();
  const qLower = q.toLowerCase();
  const matchesCommon = (s: ScheduledSession) => {
    if (selectedCerts.length > 0 && !selectedCerts.includes(s.cert.slug)) return false;
    if (onlyFav && !favSet.has(s.cert.id)) return false;
    if (qLower && !`${s.cert.name} ${sessionLabel(s)}`.toLowerCase().includes(qLower)) return false;
    return true;
  };

  // Past rounds are their own section, so the upcoming list leaves ended ones out when it is on.
  const listed = all.filter((s) => {
    if (!withPredicted && s.predicted) return false;
    if (status !== 'all' && s.regStatus !== status) return false;
    if (withPast && s.regStatus === 'ended') return false;
    return matchesCommon(s);
  });
  const pastListed = pastAll.filter(matchesCommon);

  /** Current list state as query params, with some keys replaced. */
  const listQuery = (changes: Record<string, string | string[] | undefined>) => {
    const base: Record<string, string | string[] | undefined> = {
      view: 'list',
      status: status === 'all' ? undefined : status,
      cert: selectedCerts,
      fav: onlyFav ? '1' : undefined,
      pred: withPredicted ? undefined : '0',
      past: withPast ? '1' : undefined,
      q: q || undefined,
    };
    const merged = { ...base, ...changes };
    const sp2 = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) {
      if (Array.isArray(v)) v.forEach((x) => sp2.append(k, x));
      else if (v !== undefined && v !== '') sp2.set(k, v);
    }
    const s = sp2.toString();
    return `/schedules${s ? `?${s}` : ''}`;
  };

  // ---- calendar ----
  const cal = ['all', 'mine', 'fav'].includes(first(sp.cal) ?? '') ? first(sp.cal)! : 'all';
  const dayParam = first(sp.day);
  const selectedDay = dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : monthKey(year, month) === today.slice(0, 7) ? today : null;
  // "내 시험만" follows the certifications of the user's goals.
  const goalCertIds = new Set<number>(goals.map((g) => g.certId));
  const calSessions = calAll
    .filter((s) => withPredicted || !s.predicted)
    .filter((s) => cal === 'all' || (cal === 'mine' ? goalCertIds.has(s.cert.id) : favSet.has(s.cert.id)))
    .map(toCalSession);
  const calTab = (f: string) => `/schedules${queryString({ view: 'calendar', month: monthKey(year, month), day: selectedDay ?? undefined, cal: f === 'all' ? undefined : f, pred: withPredicted ? undefined : '0' })}`;
  const predToggleHref = listQuery({ pred: withPredicted ? '0' : undefined });
  const pastToggleHref = listQuery({ past: withPast ? undefined : '1' });

  return (
    <div className="space-y-6 break-keep">
      <header className="space-y-1">
        <h1 className="t-page text-slate-900">시험 일정</h1>
        <p className="t-body text-slate-600">접수 기간과 시험일을 달력이나 목록으로 보세요. 별표를 누르면 관심 자격증에 모입니다.</p>
      </header>

      <Tabs
        label="보기 방식"
        items={[
          { href: '/schedules?view=list', label: '목록', active: view === 'list' },
          { href: '/schedules?view=calendar', label: '달력', active: view === 'calendar' },
        ]}
      />

      {view === 'calendar' ? (
        <section aria-labelledby="schedule-calendar-heading" className="space-y-4">
          <h2 id="schedule-calendar-heading" className="sr-only">
            달력으로 보기
          </h2>
          <Tabs
            label="일정 필터"
            items={[
              { href: calTab('all'), label: '전체', active: cal === 'all' },
              { href: calTab('mine'), label: '내 시험만', active: cal === 'mine' },
              { href: calTab('fav'), label: '관심 자격증', active: cal === 'fav' },
            ]}
          />
          <Card padded={false} className="p-3 md:p-5">
            <MonthCalendar
              year={year}
              month={month}
              today={today}
              sessions={calSessions}
              basePath="/schedules"
              query={{ view: 'calendar', pred: withPredicted ? undefined : '0', cal: cal === 'all' ? undefined : cal }}
              selectedDay={selectedDay}
              size="large"
            />
            <div className="mt-5 border-t border-slate-200 pt-4">
              <DayAgenda date={selectedDay} events={selectedDay ? eventsOnDay(calSessions, selectedDay) : []} today={today} />
            </div>
          </Card>
        </section>
      ) : (
        <section aria-labelledby="schedule-list-heading" className="space-y-4">
          <h2 id="schedule-list-heading" className="sr-only">
            목록으로 보기
          </h2>
          <form method="get" aria-label="일정 검색" className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="view" value="list" />
            {status !== 'all' && <input type="hidden" name="status" value={status} />}
            {selectedCerts.map((c) => (
              <input key={c} type="hidden" name="cert" value={c} />
            ))}
            {onlyFav && <input type="hidden" name="fav" value="1" />}
            {!withPredicted && <input type="hidden" name="pred" value="0" />}
            {withPast && <input type="hidden" name="past" value="1" />}
            <label className="relative flex min-w-[14rem] flex-1 items-center">
              <span className="sr-only">자격증 이름으로 찾기</span>
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
              <input
                type="search"
                name="q"
                defaultValue={q}
                placeholder="자격증 이름으로 찾기"
                className={`h-10 w-full rounded-[10px] border border-slate-300 bg-white pl-9 pr-3 text-[15px] shadow-sm placeholder:text-slate-400 ${FOCUS_RING}`}
              />
            </label>
            <button type="submit" className={buttonClass('secondary', 'md')}>
              검색
            </button>
          </form>

          <div className="space-y-2.5" data-testid="schedule-filters">
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="접수 상태">
              {STATUS_CHIPS.map((chip) => {
                const active = status === chip.value;
                return (
                  <Link
                    key={chip.value}
                    href={listQuery({ status: chip.value === 'all' ? undefined : chip.value })}
                    aria-pressed={active}
                    className={`inline-flex h-8 items-center whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium ring-1 ring-inset ${FOCUS_RING} ${
                      active ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {chip.label}
                  </Link>
                );
              })}
              <span className="mx-1 hidden h-5 w-px bg-slate-300 sm:inline-block" aria-hidden="true" />
              <Link
                href={listQuery({ fav: onlyFav ? undefined : '1' })}
                aria-pressed={onlyFav}
                className={`inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium ring-1 ring-inset ${FOCUS_RING} ${
                  onlyFav ? 'bg-amber-100 text-amber-900 ring-amber-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
                }`}
              >
                관심만
              </Link>
              <Link
                href={predToggleHref}
                aria-pressed={withPredicted}
                data-testid="chip-predicted"
                className={`inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium ring-1 ring-inset ${FOCUS_RING} ${
                  withPredicted ? 'bg-slate-100 text-slate-800 ring-slate-400' : 'bg-white text-slate-500 ring-slate-300 hover:bg-slate-50'
                }`}
              >
                예상 포함
              </Link>
              <Link
                href={pastToggleHref}
                aria-pressed={withPast}
                data-testid="chip-past"
                className={`inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium ring-1 ring-inset ${FOCUS_RING} ${
                  withPast ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
                }`}
              >
                지난 일정
              </Link>
            </div>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="자격증">
              {certs.map((c) => {
                const active = selectedCerts.includes(c.slug);
                const next = active ? selectedCerts.filter((x) => x !== c.slug) : [...selectedCerts, c.slug];
                return (
                  <Link
                    key={c.slug}
                    href={listQuery({ cert: next })}
                    aria-pressed={active}
                    className={`inline-flex h-8 items-center whitespace-nowrap rounded-full px-3 text-[13px] ring-1 ring-inset ${FOCUS_RING} ${
                      active ? 'bg-indigo-600 font-medium text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {c.name}
                  </Link>
                );
              })}
              {(selectedCerts.length > 0 || status !== 'all' || onlyFav || q || !withPredicted || withPast) && (
                <Link href="/schedules?view=list" className={`inline-flex h-8 items-center rounded px-2 text-[13px] font-medium text-indigo-700 hover:underline ${FOCUS_RING}`}>
                  필터 초기화
                </Link>
              )}
            </div>
          </div>

          <p className="t-meta" data-testid="schedule-count">
            {listed.length}건
          </p>

          {listed.length === 0 ? (
            <EmptyState
              title="조건에 맞는 일정이 없습니다."
              description="필터를 바꾸거나 초기화해 보세요. 공식 공고가 확인되면 일정이 등록됩니다."
            />
          ) : (
            <ScheduleList sessions={listed} today={today} favSet={favSet} signedIn={user !== null} />
          )}

          {withPast && (status === 'all' || status === 'ended') && (
            <section aria-labelledby="past-heading" className="space-y-3 border-t border-slate-200 pt-6" data-testid="past-section">
              <h2 id="past-heading" className="t-section text-slate-900">
                지난 일정
              </h2>
              <p className="t-meta">시험이 끝난 회차입니다. 최근 순으로 보여 줍니다.</p>
              {pastListed.length === 0 ? (
                <p className="t-body text-slate-600">조건에 맞는 지난 일정이 없습니다.</p>
              ) : (
                <ScheduleList sessions={pastListed} today={today} favSet={favSet} signedIn={user !== null} past />
              )}
            </section>
          )}
        </section>
      )}

      <p className="t-meta border-t border-slate-200 pt-5">{DISCLAIMER}</p>
    </div>
  );
}

/** A schedule list: the table on wide screens, cards on phones. */
function ScheduleList({
  sessions,
  today,
  favSet,
  signedIn,
  past = false,
}: {
  sessions: ScheduledSession[];
  today: string;
  favSet: Set<number>;
  signedIn: boolean;
  past?: boolean;
}) {
  return (
    <>
      <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] md:block">
        <table className="w-full text-[14px]" data-testid={past ? 'past-table' : 'schedule-table'}>
          <caption className="sr-only">{past ? '지난 시험 회차' : '시험 회차별 접수·시험 일정'}</caption>
          <thead className="bg-slate-50 text-left text-slate-600">
            <tr>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">자격증</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">회차</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">접수 상태</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">접수 기간</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">시험일</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">발표일</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">출처</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium"><span className="sr-only">관심·준비</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sessions.map((s) => (
              <ScheduleRow key={s.key} s={s} today={today} favorite={{ signedIn, initial: favSet.has(s.cert.id) }} />
            ))}
          </tbody>
        </table>
      </div>
      <ul className="grid gap-4 md:hidden" data-testid={past ? 'past-cards' : 'schedule-cards'}>
        {sessions.map((s) => (
          <li key={s.key}>
            <SessionCard
              session={s}
              today={today}
              prepareHref={prepareHrefFor(s)}
              favorite={{ signedIn, initial: favSet.has(s.cert.id) }}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

function ScheduleRow({
  s,
  today,
  favorite,
}: {
  s: ScheduledSession;
  today: string;
  favorite: { signedIn: boolean; initial: boolean };
}) {
  const countdown = registrationCountdown(s, today);
  const soon = closingSoon(s.regEnd, today) && s.regStatus === 'open';
  return (
    <tr data-testid="schedule-row" data-predicted={s.predicted ? 'true' : 'false'} className={`align-top ${s.predicted ? `border-l-4 ${PREDICTED_BORDER_CLASS} bg-slate-50/60` : ''}`}>
      <td className="px-4 py-3 font-semibold text-slate-900">
        <Link href={`/certs/${s.cert.slug}`} className={`rounded hover:underline ${FOCUS_RING}`}>
          {s.cert.name}
        </Link>
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-slate-700">
        {sessionLabel(s)}
        {s.predicted && <span className="ml-2 align-middle"><PredictedBadge /></span>}
      </td>
      <td className="px-4 py-3">
        <RegBadge status={s.regStatus} />
        {countdown && (
          <span className={`t-num mt-1 block whitespace-nowrap text-[13px] ${soon ? 'text-rose-700' : 'text-indigo-700'}`}>{countdown}</span>
        )}
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-slate-700">
        {s.predicted && <span className="sr-only">예상 </span>}
        {registrationPeriod(s)}
        {extraRegLabel(s.extraRegWindows) && (
          <span className="block text-xs text-slate-500">{extraRegLabel(s.extraRegWindows)}</span>
        )}
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-slate-700">
        {s.predicted && <span className="sr-only">예상 </span>}
        {formatDate(s.examStart)} <span className="t-num text-[13px] text-slate-900">({dDayOf(s.examStart, today)})</span>
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-slate-700">
        {s.predicted && <span className="sr-only">예상 </span>}
        {formatDate(s.resultDate)}
      </td>
      <td className="px-3 py-3">
        <SourceLine session={s} />
      </td>
      <td className="whitespace-nowrap px-3 py-3">
        <div className="flex flex-col items-end gap-2">
          <FavoriteButton certId={s.cert.id} certName={s.cert.name} signedIn={favorite.signedIn} initial={favorite.initial} size="sm" />
          <Link href={prepareHrefFor(s)} className={`whitespace-nowrap rounded text-[13px] font-medium text-indigo-700 hover:underline ${FOCUS_RING}`}>
            {s.predicted ? '이 회차로 준비하기' : '이 시험 준비하기'}
          </Link>
        </div>
      </td>
    </tr>
  );
}

export default tracePage('/schedules', SchedulesPage);
