import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'indigo' | 'emerald' | 'amber' | 'rose' | 'sky' | 'slate';

const TONE: Record<BadgeTone, string> = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-200',
  indigo: 'bg-indigo-50 text-indigo-800 ring-indigo-200',
  emerald: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-900 ring-amber-200',
  rose: 'bg-rose-50 text-rose-800 ring-rose-200',
  sky: 'bg-sky-50 text-sky-800 ring-sky-200',
  slate: 'bg-slate-200 text-slate-700 ring-slate-300',
};

/** Small pill with text. Colour is never the only signal: always pass a label. */
export function Badge({ tone = 'neutral', children, className = '', ...rest }: { tone?: BadgeTone; children: ReactNode; className?: string } & Record<string, unknown>) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONE[tone]} ${className}`}
      {...rest}
    >
      {children}
    </span>
  );
}
