import type { ElementType, HTMLAttributes, ReactNode } from 'react';

/** White card: 16px radius, 1px border, subtle shadow. */
export function Card({
  as: Tag = 'div',
  padded = true,
  className = '',
  children,
  ...rest
}: HTMLAttributes<HTMLElement> & { as?: ElementType; padded?: boolean; className?: string; children?: ReactNode }) {
  return (
    <Tag
      className={`rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${padded ? 'p-5' : ''} ${className}`}
      {...rest}
    >
      {children}
    </Tag>
  );
}
