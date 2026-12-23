// The semantic event colours, defined once. Every schedule surface (calendar, agenda, badges, today strip) reads from
// here. Each colour is always paired with text, never used alone.
// Full class names are written out so the Tailwind scanner sees them.

export type EventKind = 'reg' | 'exam' | 'result' | 'deadline';

export const EVENT_STYLE: Record<
  EventKind,
  { label: string; dot: string; bar: string; badge: string; text: string }
> = {
  reg: {
    label: '접수',
    dot: 'bg-emerald-500',
    bar: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200',
    text: 'text-emerald-700',
  },
  exam: {
    label: '시험',
    dot: 'bg-indigo-600',
    bar: 'bg-indigo-600',
    badge: 'bg-indigo-50 text-indigo-800 ring-1 ring-inset ring-indigo-200',
    text: 'text-indigo-700',
  },
  result: {
    label: '발표',
    dot: 'bg-amber-500',
    bar: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-200',
    text: 'text-amber-800',
  },
  deadline: {
    label: '마감 임박',
    dot: 'bg-rose-500',
    bar: 'bg-rose-500',
    badge: 'bg-rose-50 text-rose-800 ring-1 ring-inset ring-rose-200',
    text: 'text-rose-700',
  },
};

/** The 예상 (predicted) badge: slate with text, so it never reads as an official date. */
export const PREDICTED_BADGE_CLASS = 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-400 border border-dashed border-slate-400';
/** Dashed outline for predicted cards and bars. */
export const PREDICTED_BORDER_CLASS = 'border-dashed border-slate-400';

/** Registration status badges (open, upcoming, …). Shared by the schedule table, cards and the agenda. */
export const REG_STATUS_BADGE_CLASS = {
  open: 'bg-emerald-100 text-emerald-800 ring-1 ring-inset ring-emerald-200',
  upcoming: 'bg-sky-100 text-sky-800 ring-1 ring-inset ring-sky-200',
  closed: 'bg-slate-200 text-slate-700 ring-1 ring-inset ring-slate-300',
  ended: 'bg-slate-100 text-slate-500 ring-1 ring-inset ring-slate-200',
  unknown: 'bg-amber-100 text-amber-900 ring-1 ring-inset ring-amber-200',
} as const;
