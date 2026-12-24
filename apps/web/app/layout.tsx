import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { getCurrentUser } from '@/lib/session';
import { traceLayout } from '@/lib/db-trace';
import { AppNav } from './_components/app-nav';
import { FavoritesSync } from './_components/favorites-sync';

// The header reads the signed-in user on every request. Keeping the layout dynamic also keeps `next build` from
// prerendering it (for /_not-found), which would otherwise start Better Auth against the database.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'CertiHelp',
  description: 'AI 자격증 시험 준비 도우미',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#4f46e5',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await traceLayout(() => getCurrentUser());
  return (
    <html lang="ko">
      <body className="min-h-screen bg-canvas text-slate-900 antialiased print:bg-white">
        <AppNav user={user ? { name: user.name, email: user.email, isAdmin: user.role === 'admin' } : null} />
        {user && <FavoritesSync />}
        <main className="mx-auto max-w-6xl px-4 pt-6 pb-28 md:pb-12 md:pt-8 print:max-w-none print:p-0">{children}</main>
      </body>
    </html>
  );
}
