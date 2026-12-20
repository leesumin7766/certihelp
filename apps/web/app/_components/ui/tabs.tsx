import Link from 'next/link';
import { FOCUS_RING } from './button';

export interface TabItem {
  href: string;
  label: string;
  active: boolean;
}

/** Tabs that are links (work without JavaScript; the URL keeps the choice). */
export function Tabs({ items, label }: { items: TabItem[]; label: string }) {
  return (
    <nav aria-label={label} className="inline-flex rounded-[10px] bg-slate-200/70 p-1">
      {items.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.active ? 'page' : undefined}
          className={`inline-flex h-9 items-center rounded-[8px] px-4 text-[15px] font-medium whitespace-nowrap transition-colors ${FOCUS_RING} ${
            t.active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
