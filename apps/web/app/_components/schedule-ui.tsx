import Link from 'next/link';
import type { ScheduledSession } from '@certihelp/core';
import {
  REG_STATUS_BADGE,
  REG_STATUS_LABEL,
  extraRegLabel,
  formatDate,
  registrationPeriod,
  sessionLabel,
  syncSourceName,
} from '@/lib/schedule-labels';
import { announcementUrl, checkedLabel, dDayOf, registrationCountdown } from '@/lib/schedule-view';

export const DISCLAIMER =
  '일정은 공식 공고를 옮겨 적은 것이며 바뀔 수 있습니다. 접수 전 반드시 시행기관 공식 사이트에서 다시 확인하세요.';

/** Status badge. whitespace-nowrap keeps "접수 중" on one line on narrow screens. */
export function RegBadge({ status }: { status: ScheduledSession['regStatus'] }) {
  return (
    <span
      data-testid="reg-status"
      data-status={status}
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${REG_STATUS_BADGE[status]}`}
    >
      {REG_STATUS_LABEL[status]}
    </span>
  );
}

/** Source link and last-checked date, shown under every schedule. */
export function SourceLine({ session }: { session: ScheduledSession }) {
  const href = session.sourceUrl ?? session.cert.officialUrl;
  return (
    <p className="break-keep text-xs text-slate-500">
      출처{' '}
      {syncSourceName(session.source) && <span>{syncSourceName(session.source)} · </span>}
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="text-indigo-700 underline hover:no-underline">
          공식 공고 보기
        </a>
      ) : (
        '없음'
      )}{' '}
      · {checkedLabel(session.checkedAt)}
    </p>
  );
}

/**
 * One registration session as a card (dashboard and mobile schedule list). Shows the countdown to the registration
 * deadline or start, the exam date with its D-day, and the two actions: the announcement and "이 시험 준비하기".
 */
export function SessionCard({
  session,
  today,
  prepareHref,
}: {
  session: ScheduledSession;
  today: string;
  prepareHref: string;
}) {
  const countdown = registrationCountdown(session, today);
  return (
    <article className="flex h-full flex-col gap-3 rounded-lg border border-slate-200 bg-white p-5 shadow-sm break-keep">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-slate-900">{session.cert.name}</h3>
          <p className="mt-0.5 text-sm text-slate-600">{sessionLabel(session)}</p>
        </div>
        <RegBadge status={session.regStatus} />
      </div>
      <dl className="grid gap-1 text-sm text-slate-700">
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-slate-500">접수</dt>
          <dd>{registrationPeriod(session)}</dd>
          {countdown && <dd className="font-semibold text-indigo-700">{countdown}</dd>}
        </div>
        {extraRegLabel(session.extraRegWindows) && (
          <div className="flex flex-wrap gap-x-2">
            <dt className="sr-only">추가 접수</dt>
            <dd className="text-xs text-slate-600">{extraRegLabel(session.extraRegWindows)}</dd>
          </div>
        )}
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-slate-500">시험일</dt>
          <dd>
            {formatDate(session.examStart)}{' '}
            <span className="font-semibold text-slate-900">({dDayOf(session.examStart, today)})</span>
          </dd>
        </div>
      </dl>
      <SourceLine session={session} />
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        {announcementUrl(session) && (
          <a
            href={announcementUrl(session)!}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            접수 공고 보기
          </a>
        )}
        <Link
          href={prepareHref}
          className="inline-flex items-center rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
        >
          이 시험 준비하기
        </Link>
      </div>
    </article>
  );
}
