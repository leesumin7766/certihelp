import type { ReactNode } from 'react';

/** Section title (17px semibold) with an optional description and an action on the right. */
export function SectionHeader({
  id,
  title,
  description,
  action,
  as: Tag = 'h2',
}: {
  id?: string;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  as?: 'h1' | 'h2' | 'h3';
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <Tag id={id} className="t-section text-slate-900">
          {title}
        </Tag>
        {description && <p className="t-meta mt-0.5">{description}</p>}
      </div>
      {action}
    </div>
  );
}
