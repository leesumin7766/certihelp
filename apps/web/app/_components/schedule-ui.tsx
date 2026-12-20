import Link from 'next/link';
import { CalendarPlus, ExternalLink } from 'lucide-react';
import type { ScheduledSession } from '@certihelp/core';
import {
  REG_STATUS_LABEL,
  extraRegLabel,
  formatDate,
  registrationPeriod,
  sessionLabel,
  syncSourceName,
} from '@/lib/schedule-labels';
import { announcementUrl, checkedLabel, dDayOf, registrationCountdown } from '@/lib/schedule-view';
import { REG_STATUS_BADGE_CLASS } from '@/lib/event-style';
import { closingSoon } from '@/lib/calendar-grid';
import { Badge, buttonClass, FOCUS_RING } from './ui';
import { FavoriteButton } from './favorite-button';

export const DISCLAIMER =
  '일정은 공식 공고를 옮겨 적은 것이며 바뀔 수 있습니다. 접수 전 반드시 시행기관 공식 사이트에서 다시 확인하세요.';

/** Status badge with text. whitespace-nowrap keeps "접수 중" on one line on narrow screens. */
export function RegBadge({ status }: { status: ScheduledSession['regStatus'] }) {
  return (
    <span
      data-testid="reg-status"
      data-status={status}
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${REG_STATUS_BADGE_CLASS[status]}`}
    >
      {REG_STATUS_LABEL[status]}
    </span>
  );
}

/** Source link and last-checked date, shown under every schedule. */
export function SourceLine({ session }: { session: ScheduledSession }) {
  const href = session.sourceUrl ?? session.cert.officialUrl;
  return (
    <p className="t-meta break-keep">
      출처{' '}
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={`rounded text-indigo-700 underline underline-offset-2 hover:no-underline ${FOCUS_RING}`}
        >
          {syncSourceName(session.source) ?? '공식 공고 보기'}
        </a>
      ) : (
        '없음'
      )}{' '}
      · {checkedLabel(session.checkedAt)}
    </p>
  );
}

/** Calendar file for one session (all-day events: 접수 시작·마감, 시험일, 발표일). */
export function calendarHref(sessionId: number): string {
  return `/api/calendar/session/${sessionId}.ics`;
}

/**
 * One registration session as a card (mobile list, home agenda). Shows the registration countdown, the exam date with its
 * D-day, the source, and the actions: official site, calendar file, and 이 시험 준비하기.
 */
export function SessionCard({
  session,
  today,
  prepareHref,
  favorite,
}: {
  session: ScheduledSession;
  today: string;
  prepareHref: string;
  favorite?: { signedIn: boolean; initial: boolean };
}) {
  const countdown = registrationCountdown(session, today);
  const soon = closingSoon(session.regEnd, today) && session.regStatus === 'open';
  const official = announcementUrl(session);
  return (
    <article className="flex h-full flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] break-keep">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="t-body font-semibold text-slate-900">{session.cert.name}</h3>
          <p className="t-meta mt-0.5">{sessionLabel(session)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <RegBadge status={session.regStatus} />
          {favorite && (
            <FavoriteButton
              certId={session.cert.id}
              certName={session.cert.name}
              signedIn={favorite.signedIn}
              initial={favorite.initial}
              size="sm"
            />
          )}
        </div>
      </div>
      {countdown && (
        <p className={`t-num text-[15px] ${soon ? 'text-rose-700' : 'text-indigo-700'}`} data-testid="reg-countdown">
          {countdown}
        </p>
      )}
      <dl className="grid gap-2 text-[14px] sm:grid-cols-2">
        <div>
          <dt className="t-meta">접수 기간</dt>
          <dd className="text-slate-800">
            {registrationPeriod(session)}
            {extraRegLabel(session.extraRegWindows) && (
              <span className="t-meta block">{extraRegLabel(session.extraRegWindows)}</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="t-meta">시험일</dt>
          <dd className="text-slate-800">
            {formatDate(session.examStart)}{' '}
            <span className="t-num text-slate-900">({dDayOf(session.examStart, today)})</span>
          </dd>
        </div>
        <div>
          <dt className="t-meta">발표일</dt>
          <dd className="text-slate-800">{formatDate(session.resultDate)}</dd>
        </div>
      </dl>
      <SourceLine session={session} />
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        <Link href={prepareHref} className={buttonClass('primary', 'sm')}>
          이 시험 준비하기
        </Link>
        {official && (
          <a
            href={official}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass('secondary', 'sm')}
          >
            <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
            공식 접수처
          </a>
        )}
        <a href={calendarHref(session.id)} className={buttonClass('ghost', 'sm')}>
          <CalendarPlus aria-hidden="true" className="h-3.5 w-3.5" />
          캘린더에 추가
        </a>
      </div>
    </article>
  );
}

/** A small "D-n" style tag for lists. */
export function DDayTag({ date, today }: { date: string; today: string }) {
  return <Badge tone="indigo" className="t-num">{dDayOf(date, today)}</Badge>;
}
