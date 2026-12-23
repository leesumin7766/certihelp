import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  buildMonthGrid,
  monthKey,
  monthLabel,
  shiftMonth,
  WEEKDAYS_KO,
  type MonthCell,
} from '@/lib/calendar-grid';
import { dayKinds, regBarsForWeek, weekDates, type CalSession, type DayEvent } from '@/lib/calendar-events';
import { closingSoon } from '@/lib/calendar-grid';
import { EVENT_STYLE } from '@/lib/event-style';
import { FOCUS_RING, buttonClass } from './ui';

/** Query params that point at this calendar: kept when the user moves between months and days. */
export type CalendarQuery = Record<string, string | undefined>;

export function queryString(params: CalendarQuery): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') sp.set(k, v);
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

/** Predicted registration bars: diagonal hatching instead of a solid colour (the legend shows the same pattern). */
const PREDICTED_HATCH = 'repeating-linear-gradient(135deg, rgb(100 116 139) 0 2px, rgb(226 232 240) 2px 4px)';

const DAY_ROW_PX = 28; // space reserved for the day number, above the bars
const LANE_PX = 7; // one registration bar
const MAX_LANES = 3;

/**
 * Month grid, Sunday first. Registration periods are bars across the days they cover; exam and result dates are dots.
 * Every day is a link to ?day=YYYY-MM-DD, so the agenda below shows that day. Server-rendered, no script needed.
 */
export function MonthCalendar({
  year,
  month,
  today,
  sessions,
  basePath,
  query,
  selectedDay,
  size = 'comfortable',
}: {
  year: number;
  month: number;
  today: string;
  sessions: CalSession[];
  basePath: string;
  query: CalendarQuery;
  selectedDay: string | null;
  size?: 'comfortable' | 'large';
}) {
  const weeks = buildMonthGrid(year, month);
  const prev = shiftMonth(year, month, -1);
  const next = shiftMonth(year, month, 1);
  const prevHref = `${basePath}${queryString({ ...query, month: monthKey(prev.year, prev.month) })}`;
  const nextHref = `${basePath}${queryString({ ...query, month: monthKey(next.year, next.month) })}`;
  const todayHref = `${basePath}${queryString({ ...query, month: monthKey(Number(today.slice(0, 4)), Number(today.slice(5, 7))), day: today })}`;
  const cellMinH = size === 'large' ? 'min-h-[84px] md:min-h-[112px]' : 'min-h-[56px] md:min-h-[84px]';

  return (
    <div data-testid="month-calendar" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="t-section text-slate-900" data-testid="calendar-title" aria-live="polite">
          {monthLabel(year, month)}
        </h2>
        <div className="flex items-center gap-1.5">
          <Link href={prevHref} aria-label="이전 달" className={buttonClass('secondary', 'sm', 'px-2')}>
            <ChevronLeft aria-hidden="true" className="h-4 w-4" />
          </Link>
          <Link href={todayHref} className={buttonClass('secondary', 'sm')}>
            오늘
          </Link>
          <Link href={nextHref} aria-label="다음 달" className={buttonClass('secondary', 'sm', 'px-2')}>
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/70">
          {WEEKDAYS_KO.map((w, i) => (
            <div
              key={w}
              className={`py-2 text-center text-[12px] font-semibold ${i === 0 ? 'text-rose-600' : i === 6 ? 'text-sky-700' : 'text-slate-500'}`}
              aria-hidden="true"
            >
              {w}
            </div>
          ))}
        </div>
        <div role="table" aria-label={`${monthLabel(year, month)} 일정표`} className="block" data-testid="calendar-grid">
          {weeks.map((week) => (
            <WeekRow
              key={week[0].date}
              week={week}
              sessions={sessions}
              today={today}
              basePath={basePath}
              query={query}
              selectedDay={selectedDay}
              cellMinH={cellMinH}
            />
          ))}
        </div>
      </div>

      <Legend />
    </div>
  );
}

function WeekRow({
  week,
  sessions,
  today,
  basePath,
  query,
  selectedDay,
  cellMinH,
}: {
  week: MonthCell[];
  sessions: CalSession[];
  today: string;
  basePath: string;
  query: CalendarQuery;
  selectedDay: string | null;
  cellMinH: string;
}) {
  const bars = regBarsForWeek(sessions, weekDates(week[0].date), today).filter((b) => b.lane < MAX_LANES);
  const barTop = DAY_ROW_PX;
  return (
    <div className="relative grid grid-cols-7 border-b border-slate-100 last:border-b-0">
      {week.map((cell) => {
        const kinds = dayKinds(sessions, cell.date);
        const isToday = cell.date === today;
        const isSelected = cell.date === selectedDay;
        const href = `${basePath}${queryString({ ...query, month: cell.date.slice(0, 7), day: cell.date })}`;
        const hasExam = kinds.includes('exam');
        const hasResult = kinds.includes('result');
        const dayColor = !cell.inMonth
          ? 'text-slate-300'
          : cell.dow === 0
            ? 'text-rose-600'
            : cell.dow === 6
              ? 'text-sky-700'
              : 'text-slate-800';
        return (
          <Link
            key={cell.date}
            href={href}
            scroll={false}
            data-testid="cal-day"
            data-date={cell.date}
            data-in-month={cell.inMonth ? 'true' : 'false'}
            aria-current={isSelected ? 'date' : undefined}
            aria-label={`${cell.date.replaceAll('-', '.')}${hasExam ? ' 시험일' : ''}${hasResult ? ' 발표일' : ''}`}
            className={`relative block ${cellMinH} border-r border-slate-100 p-1 last:border-r-0 md:p-1.5 ${FOCUS_RING} focus-visible:z-10 ${
              isSelected ? 'bg-indigo-50' : cell.inMonth ? 'hover:bg-slate-50' : 'bg-slate-50/60 hover:bg-slate-100'
            }`}
          >
            <span
              className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[13px] t-num ${dayColor} ${
                isToday ? 'bg-indigo-600 !text-white' : ''
              }`}
            >
              {cell.day}
            </span>
            {(hasExam || hasResult) && (
              <span className="absolute bottom-1.5 left-1/2 flex -translate-x-1/2 gap-1" aria-hidden="true">
                {hasExam && <span data-testid="cal-exam-dot" data-date={cell.date} className={`h-1.5 w-1.5 rounded-full ${EVENT_STYLE.exam.dot}`} />}
                {hasResult && <span data-testid="cal-result-dot" data-date={cell.date} className={`h-1.5 w-1.5 rounded-full ${EVENT_STYLE.result.dot}`} />}
              </span>
            )}
          </Link>
        );
      })}
      {/* Registration bars: an overlay, so one bar can cross several days. Pointer events pass through to the days. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-full">
        {bars.map((b) => {
          const width = ((b.endCol - b.startCol + 1) / 7) * 100;
          const left = (b.startCol / 7) * 100;
          // A bar that starts or ends in another week is cut flat at this row's edge.
          const startsHere = b.from >= week[0].date;
          const endsHere = b.to <= week[6].date;
          return (
            <span
              key={`${b.sessionId}-${week[0].date}`}
              data-testid="cal-reg-bar"
              data-session={b.sessionId}
              data-from={b.from}
              data-to={b.to}
              title={`${b.predicted ? '예상 ' : ''}${b.certName} 접수 ${b.from.replaceAll('-', '.')} ~ ${b.to.replaceAll('-', '.')}`}
              data-predicted={b.predicted ? 'true' : 'false'}
              className={`absolute h-[5px] ${b.predicted ? '' : b.closingSoon ? EVENT_STYLE.deadline.bar : EVENT_STYLE.reg.bar} ${startsHere ? 'rounded-l-full' : ''} ${endsHere ? 'rounded-r-full' : ''}`}
              style={{
                left: `calc(${left}% + 3px)`,
                width: `calc(${width}% - 6px)`,
                top: `${barTop + b.lane * LANE_PX}px`,
                ...(b.predicted ? { backgroundImage: PREDICTED_HATCH } : {}),
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

function Legend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-slate-600" aria-label="달력 범례">
      <li className="flex items-center gap-1.5">
        <span className={`inline-block h-1.5 w-5 rounded-full ${EVENT_STYLE.reg.bar}`} aria-hidden="true" />
        {EVENT_STYLE.reg.label} 기간
      </li>
      <li className="flex items-center gap-1.5">
        <span className={`inline-block h-1.5 w-5 rounded-full ${EVENT_STYLE.deadline.bar}`} aria-hidden="true" />
        {EVENT_STYLE.deadline.label}(3일 이내 마감)
      </li>
      <li className="flex items-center gap-1.5">
        <span className={`inline-block h-2 w-2 rounded-full ${EVENT_STYLE.exam.dot}`} aria-hidden="true" />
        {EVENT_STYLE.exam.label}일
      </li>
      <li className="flex items-center gap-1.5">
        <span className={`inline-block h-2 w-2 rounded-full ${EVENT_STYLE.result.dot}`} aria-hidden="true" />
        {EVENT_STYLE.result.label}일
      </li>
      <li className="flex items-center gap-1.5" data-testid="legend-predicted">
        <span className="inline-block h-1.5 w-5 rounded-full" style={{ backgroundImage: PREDICTED_HATCH }} aria-hidden="true" />
        예상 일정 (작년 기준)
      </li>
    </ul>
  );
}

/** Agenda for one day: the events on that date, with the certification and a link to its page. */
export function DayAgenda({
  date,
  events,
  today,
}: {
  date: string | null;
  events: DayEvent[];
  today: string;
}) {
  if (!date) {
    return <p className="t-meta">날짜를 누르면 그날의 일정이 여기 보입니다.</p>;
  }
  const title = `${date.replaceAll('-', '.')} 일정`;
  return (
    <section aria-labelledby="day-agenda-heading" data-testid="cal-agenda" className="space-y-2">
      <h3 id="day-agenda-heading" className="t-section text-slate-900">
        {title}
      </h3>
      {events.length === 0 ? (
        <p className="t-body text-slate-600">이 날은 예정된 일정이 없습니다.</p>
      ) : (
        <ul className="space-y-2">
          {events.map((e) => {
            const tone = badgeKind(e, today);
            return (
              <li key={`${e.kind}-${e.session.key}`} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${EVENT_STYLE[tone].badge}`}>
                  {DAY_EVENT_SHORT[e.kind]}
                </span>
                {e.session.predicted && (
                  <span className="inline-flex whitespace-nowrap rounded-full border border-dashed border-slate-400 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                    예상
                  </span>
                )}
                <Link href={`/certs/${e.session.certSlug}?session=${encodeURIComponent(e.session.key)}#prepare`} className={`rounded font-medium text-slate-900 hover:underline ${FOCUS_RING}`}>
                  {e.session.certName}
                </Link>
                <span className="t-meta">{e.session.roundLabel}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const DAY_EVENT_SHORT: Record<DayEvent['kind'], string> = {
  'reg-start': '접수 시작',
  'reg-end': '접수 마감',
  exam: '시험',
  result: '발표',
};

/** Registration deadlines inside three days use the rose colour; other events use their own. */
function badgeKind(e: DayEvent, today: string): 'reg' | 'exam' | 'result' | 'deadline' {
  if (e.kind === 'reg-start' || e.kind === 'reg-end') {
    return e.kind === 'reg-end' && closingSoon(e.session.regEnd, today) ? 'deadline' : 'reg';
  }
  return e.kind === 'exam' ? 'exam' : 'result';
}
