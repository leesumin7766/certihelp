import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'CertiHelp',
  description: 'AI 자격증 시험 준비 도우미',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased print:bg-white">
        <header className="border-b border-slate-200 bg-white print:hidden" data-print-hide>
          <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
            <Link href="/" className="text-lg font-bold tracking-tight text-indigo-700">
              CertiHelp
            </Link>
            <nav aria-label="주 메뉴" className="flex items-center gap-5">
              <Link href="/" className="text-sm text-slate-600 hover:text-slate-900">
                시험 목록
              </Link>
              <Link href="/settings" className="text-sm text-slate-600 hover:text-slate-900">
                설정
              </Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
