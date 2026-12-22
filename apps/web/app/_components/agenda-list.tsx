import { groupByWeek } from '@/lib/calendar-grid';
import type { ScheduledSession } from '@certihelp/core';
import { nextEvent } from '@/lib/schedule-view';
import { prepareHrefFor } from '@/lib/schedule-labels';
import { SessionCard } from './schedule-ui';
import { SectionHeader } from './ui';

export interface AgendaItem {
  session: ScheduledSession;
  next: { kind: string; label: string; date: string };
}

/** "다가오는 일정": sessions sorted by their next dated event, grouped by week (이번 주, 다음 주, 12월 넷째 주 …). */
export function AgendaList({
  sessions,
  today,
  favoriteIds,
  signedIn,
  emptyText,
}: {
  sessions: ScheduledSession[];
  today: string;
  favoriteIds: Set<number>;
  signedIn: boolean;
  emptyText: string;
}) {
  const items: AgendaItem[] = [];
  for (const session of sessions) {
    const next = nextEvent(session, today);
    if (next) items.push({ session, next });
  }
  items.sort((a, b) => a.next.date.localeCompare(b.next.date) || a.session.examStart.localeCompare(b.session.examStart));
  if (items.length === 0) return <p className="t-body text-slate-600">{emptyText}</p>;
  const groups = groupByWeek(items, (i) => i.next.date, today);
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section key={`${g.key}-${g.label}`} aria-label={g.label} className="space-y-3">
          <h3 className="t-meta font-semibold text-slate-700">{g.label}</h3>
          <ul className="grid gap-3 md:grid-cols-2">
            {g.items.map((item) => (
              <li key={`${item.session.key}-${item.next.kind}`} className="flex flex-col gap-2">
                <p className="text-[13px] font-medium text-slate-700">
                  <span className="whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-800 ring-1 ring-inset ring-slate-200">
                    {item.next.label}
                  </span>{' '}
                  <span className="t-num">{item.next.date.replaceAll('-', '.')}</span>
                </p>
                <SessionCard
                  session={item.session}
                  today={today}
                  prepareHref={prepareHrefFor(item.session)}
                  favorite={{ signedIn, initial: favoriteIds.has(item.session.cert.id) }}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

