// Turns scheduled sessions into calendar markers: registration bars that span days, exam and result dots, and the
// day agenda. Pure, shared by the server-rendered calendar and the tests.
import { closingSoon, diffDays, weekStartOf, addDaysYmd } from './calendar-grid';

/** The subset of a scheduled session the calendar needs. */
export interface CalSession {
  id: number;
  /** Identity in links and keys: the session id, or the predicted key (see core predict.ts). */
  key: string;
  /** A predicted round: drawn dashed and labelled 예상. */
  predicted: boolean;
  certId: number;
  certSlug: string;
  certName: string;
  roundLabel: string;
  regStart: string | null;
  regEnd: string | null;
  examStart: string;
  resultDate: string | null;
}

export type DayEventKind = 'reg-start' | 'reg-end' | 'exam' | 'result';

export interface DayEvent {
  kind: DayEventKind;
  date: string;
  session: CalSession;
}

export const DAY_EVENT_LABEL: Record<DayEventKind, string> = {
  'reg-start': '접수 시작',
  'reg-end': '접수 마감',
  exam: '시험일',
  result: '합격 발표',
};

/** Every event that falls on `date`, in a stable order (registration first, then exam, then result). */
export function eventsOnDay(sessions: CalSession[], date: string): DayEvent[] {
  const out: DayEvent[] = [];
  for (const s of sessions) {
    if (s.regStart === date) out.push({ kind: 'reg-start', date, session: s });
    if (s.regEnd === date) out.push({ kind: 'reg-end', date, session: s });
    if (s.examStart === date) out.push({ kind: 'exam', date, session: s });
    if (s.resultDate === date) out.push({ kind: 'result', date, session: s });
  }
  const order: Record<DayEventKind, number> = { 'reg-start': 0, 'reg-end': 1, exam: 2, result: 3 };
  return out.sort((a, b) => order[a.kind] - order[b.kind] || a.session.certName.localeCompare(b.session.certName));
}

/** Whether any event falls on `date` (used for the dots). */
export function dayKinds(sessions: CalSession[], date: string): DayEventKind[] {
  return [...new Set(eventsOnDay(sessions, date).map((e) => e.kind))];
}

export interface RegBar {
  sessionId: number;
  sessionKey: string;
  predicted: boolean;
  certName: string;
  /** 0 = Sunday … 6 = Saturday, inclusive */
  startCol: number;
  endCol: number;
  /** Row inside the week, so overlapping registrations stack. */
  lane: number;
  closingSoon: boolean;
  /** First and last day that the bar covers, for the accessible label. */
  from: string;
  to: string;
}

/**
 * The registration bars of one week (seven dates, Sunday first). A bar is clipped to the week. Overlapping bars take
 * separate lanes (greedy, earliest start first).
 */
export function regBarsForWeek(sessions: CalSession[], weekDates: string[], today: string): RegBar[] {
  const first = weekDates[0];
  const last = weekDates[6];
  const candidates = sessions
    .filter((s) => s.regStart && s.regEnd && s.regStart <= last && s.regEnd >= first)
    .sort((a, b) => (a.regStart! < b.regStart! ? -1 : a.regStart! > b.regStart! ? 1 : a.id - b.id));
  const laneEnds: number[] = [];
  const bars: RegBar[] = [];
  for (const s of candidates) {
    const from = s.regStart! < first ? first : s.regStart!;
    const to = s.regEnd! > last ? last : s.regEnd!;
    const startCol = diffDays(first, from);
    const endCol = diffDays(first, to);
    let lane = laneEnds.findIndex((end) => end < startCol);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(endCol);
    } else {
      laneEnds[lane] = endCol;
    }
    bars.push({
      sessionId: s.id,
      sessionKey: s.key,
      predicted: s.predicted,
      certName: s.certName,
      startCol,
      endCol,
      lane,
      closingSoon: closingSoon(s.regEnd, today),
      from: s.regStart!,
      to: s.regEnd!,
    });
  }
  return bars;
}

/** The seven dates of the week that starts on `weekStart` (a Sunday). */
export function weekDates(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysYmd(weekStart, i));
}

export { weekStartOf };
