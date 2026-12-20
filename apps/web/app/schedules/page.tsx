import Link from 'next/link';
import { listCertifications, listScheduled, REG_STATUSES, todayInSeoul, type RegStatus } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { REG_STATUS_LABEL, formatDate, registrationCountdown, registrationPeriod, sessionLabel, dDayOf } from '@/lib/schedule-view';
import { extraRegLabel } from '@/lib/schedule-labels';
import { DISCLAIMER, RegBadge, SessionCard, SourceLine } from '../_components/schedule-ui';

export const dynamic = 'force-dynamic';

export const metadata = { title: '시험 일정 · CertiHelp' };

type Search = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Schedule page: a filter form (plain GET, works without JavaScript), a table on wide screens, cards on narrow ones. */
export default async function SchedulesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const statusParam = first(sp.status);
  const status: RegStatus | 'all' = (REG_STATUSES as readonly string[]).includes(statusParam ?? '')
    ? (statusParam as RegStatus)
    : 'all';
  const today = todayInSeoul();
  const db = await getDb();
  const certs = await listCertifications(db);
  const certParam = first(sp.cert);
  const cert = certs.some((c) => c.slug === certParam) ? certParam! : 'all';
  const sessions = await listScheduled(db, today, {
    certSlug: cert === 'all' ? undefined : cert,
    regStatus: status === 'all' ? undefined : status,
  });

  return (
    <div className="space-y-6 break-keep">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">시험 일정</h1>
        <p className="mt-1 text-sm text-slate-600">
          접수 상태와 자격증으로 골라 보세요. 목록의 &apos;이 시험 준비하기&apos;로 목표 시험을 등록할 수 있습니다.
        </p>
      </div>

      <form method="get" aria-label="일정 필터" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <label className="flex flex-col gap-1 text-sm text-slate-700">
          접수 상태
          <select name="status" defaultValue={status} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="all">전체</option>
            {REG_STATUSES.map((s) => (
              <option key={s} value={s}>
                {REG_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-slate-700">
          자격증
          <select name="cert" defaultValue={cert} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="all">전체</option>
            {certs.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium whitespace-nowrap text-white hover:bg-indigo-700">
          필터 적용
        </button>
        <Link href="/schedules" className="py-2 text-sm text-slate-600 hover:underline">
          초기화
        </Link>
      </form>

      <p className="text-sm text-slate-600" data-testid="schedule-count">
        {sessions.length}건
      </p>

      {sessions.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">
          조건에 맞는 일정이 없습니다. 필터를 바꿔 보세요. 공식 공고가 확인되면 일정이 등록됩니다.
        </p>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm md:block">
            <table className="w-full text-sm" data-testid="schedule-table">
              <caption className="sr-only">시험 회차별 접수·시험 일정</caption>
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">자격증</th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">회차</th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">접수 상태</th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">접수 기간</th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">시험일</th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">발표일</th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">출처</th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium"><span className="sr-only">준비</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessions.map((s) => (
                  <tr key={s.id} data-testid="schedule-row">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <Link href={`/certs/${s.cert.slug}`} className="hover:underline">
                        {s.cert.name}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">{sessionLabel(s)}</td>
                    <td className="px-4 py-3">
                      <RegBadge status={s.regStatus} />
                      {registrationCountdown(s, today) && (
                        <span className="ml-2 whitespace-nowrap text-xs font-semibold text-indigo-700">{registrationCountdown(s, today)}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {registrationPeriod(s)}
                      {extraRegLabel(s.extraRegWindows) && (
                        <span className="block text-xs text-slate-500">{extraRegLabel(s.extraRegWindows)}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {formatDate(s.examStart)} <span className="text-xs text-slate-500">({dDayOf(s.examStart, today)})</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">{formatDate(s.resultDate)}</td>
                    <td className="px-4 py-3">
                      <SourceLine session={s} />
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/certs/${s.cert.slug}?session=${s.id}#prepare`} className="whitespace-nowrap text-indigo-700 hover:underline">
                        이 시험 준비하기
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-4 md:hidden" data-testid="schedule-cards">
            {sessions.map((s) => (
              <li key={s.id}>
                <SessionCard session={s} today={today} prepareHref={`/certs/${s.cert.slug}?session=${s.id}#prepare`} />
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="rounded-md bg-amber-50 p-4 text-sm text-amber-900">{DISCLAIMER}</p>
    </div>
  );
}
