import Link from 'next/link';
import { CalendarPlus, ExternalLink } from 'lucide-react';
import type { ScheduledSession } from '@certihelp/core';
import {
  REG_STATUS_LABEL,
  extraRegLabel,
  formatDate,
  isQnetUrl,
  prepareHrefFor,
  registrationPeriod,
  sessionLabel,
  syncSourceName,
} from '@/lib/schedule-labels';
import { announcementUrl, checkedLabel, dDayOf, registrationCountdown } from '@/lib/schedule-view';
import { PREDICTED_BADGE_CLASS, PREDICTED_BORDER_CLASS, REG_STATUS_BADGE_CLASS } from '@/lib/event-style';
import { closingSoon } from '@/lib/calendar-grid';
import { Badge, buttonClass, FOCUS_RING } from './ui';
import { FavoriteButton } from './favorite-button';

export const DISCLAIMER =
  '일정은 공식 공고를 옮겨 적은 것이며 바뀔 수 있습니다. 접수 전 반드시 시행기관 공식 사이트에서 다시 확인하세요. 예상 일정은 작년 일정을 기준으로 계산한 것이며 실제와 다를 수 있습니다.';

/** The 예상 badge: a predicted round, not an official one. The text is what a screen reader and a plain view both read. */
export function PredictedBadge() {
  return (
    <span
      data-testid="predicted-badge"
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${PREDICTED_BADGE_CLASS}`}
    >
      예상
    </span>
  );
}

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

/** Source link and last-checked date, shown under every schedule. A predicted round says what it is based on instead. */
export function SourceLine({ session }: { session: ScheduledSession }) {
  if (session.predicted) {
    return (
      <p className="t-meta break-keep" data-testid="predicted-basis">
        작년 {session.round}회 일정 기준 · 공식 공고 전
      </p>
    );
  }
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

/** Calendar file for one session (all-day events: 접수 시작·마감, 시험일, 발표일). `key` is the session id or a predicted key. */
export function calendarHref(key: number | string): string {
  return `/api/calendar/session/${key}.ics`;
}

/** Screen-reader prefix for predicted dates, so a date never reads as official. */
function Predicted({ on }: { on: boolean }) {
  return on ? <span className="sr-only">예상 </span> : null;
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
  const predicted = session.predicted;
  return (
    <article
      className={`flex h-full flex-col gap-3 rounded-2xl border bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] break-keep ${
        predicted ? `${PREDICTED_BORDER_CLASS} bg-slate-50/50` : 'border-slate-200'
      }`}
      data-predicted={predicted ? 'true' : 'false'}
    >
      {/* Phones: title on its own line, badges below it, so the name is never squeezed by the badges. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 sm:flex-1">
          <h3 className="t-body font-semibold text-slate-900">{session.cert.name}</h3>
          <p className="t-meta mt-0.5">{sessionLabel(session)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {predicted && <PredictedBadge />}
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
            <Predicted on={predicted} />
            {registrationPeriod(session)}
            {extraRegLabel(session.extraRegWindows) && (
              <span className="t-meta block">{extraRegLabel(session.extraRegWindows)}</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="t-meta">시험일</dt>
          <dd className="text-slate-800">
            <Predicted on={predicted} />
            {formatDate(session.examStart)}{' '}
            <span className="t-num text-slate-900">({dDayOf(session.examStart, today)})</span>
          </dd>
        </div>
        <div>
          <dt className="t-meta">발표일</dt>
          <dd className="text-slate-800">
            {resultLabel(session)}
          </dd>
        </div>
      </dl>
      <SourceLine session={session} />
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        <Link href={prepareHref} className={buttonClass('primary', 'sm')}>
          {predicted ? '이 회차로 준비하기' : '이 시험 준비하기'}
        </Link>
        {official && (
          <a
            href={official}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass('secondary', 'sm')}
          >
            <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
            {predicted ? (isQnetUrl(official) ? '큐넷 일정 확인' : '공식 사이트') : '공식 접수처'}
          </a>
        )}
        <a href={calendarHref(session.key)} className={buttonClass('ghost', 'sm')}>
          <CalendarPlus aria-hidden="true" className="h-3.5 w-3.5" />
          캘린더에 추가
        </a>
      </div>
    </article>
  );
}

/** The announcement date, or "발표 전" wording for a predicted round (nothing is published yet). */
function resultLabel(s: ScheduledSession): string {
  if (!s.resultDate) return '미정';
  return `${s.predicted ? '예상 ' : ''}${formatDate(s.resultDate)}`;
}

/** A small "D-n" style tag for lists. */
export function DDayTag({ date, today }: { date: string; today: string }) {
  return <Badge tone="indigo" className="t-num">{dDayOf(date, today)}</Badge>;
}
