import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';
import { getCurrentUser } from '@/lib/session';
import { SignOutButton } from './sign-out-button';

// The header reads the signed-in user on every request. Keeping the layout dynamic also keeps `next build` from
// prerendering it (for /_not-found), which would otherwise start Better Auth against the database.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'CertiHelp',
  description: 'AI 자격증 시험 준비 도우미',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  return (
    <html lang="ko">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased print:bg-white">
        <header className="border-b border-slate-200 bg-white print:hidden" data-print-hide>
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
            <Link href="/" className="shrink-0 text-lg font-bold tracking-tight text-indigo-700">
              CertiHelp
            </Link>
            <nav aria-label="주 메뉴" className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 whitespace-nowrap sm:gap-x-5">
              <Link href="/" className="text-sm text-slate-600 hover:text-slate-900">
                시험 목록
              </Link>
              {user?.role === 'admin' && (
                <Link href="/admin" className="text-sm text-slate-600 hover:text-slate-900">
                  관리 페이지
                </Link>
              )}
              <Link href="/settings" className="text-sm text-slate-600 hover:text-slate-900">
                설정
              </Link>
              {user ? (
                <>
                  <span className="flex flex-col items-end leading-tight">
                    <span className="text-sm font-medium text-slate-900" data-testid="current-user">
                      {user.name}
                    </span>
                    <span className="hidden max-w-[14rem] truncate text-xs text-slate-500 sm:block" title={user.email}>
                      {user.email}
                    </span>
                  </span>
                  <SignOutButton />
                </>
              ) : (
                <Link href="/sign-in" className="text-sm text-slate-600 hover:text-slate-900">
                  로그인
                </Link>
              )}
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
