'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookOpen, CalendarDays, CircleHelp, House, LogIn, MoreHorizontal, Settings, ShieldCheck } from 'lucide-react';
import { SignOutButton } from '../sign-out-button';
import { buttonClass, FOCUS_RING } from './ui';

export interface NavUser {
  name: string;
  email: string;
  isAdmin: boolean;
}

interface NavItem {
  href: string;
  label: string;
  icon: typeof House;
  /** Paths that count as "this section" for the active state. */
  match: string[];
}

const MAIN_ITEMS: NavItem[] = [
  { href: '/', label: '홈', icon: House, match: ['/'] },
  { href: '/schedules', label: '일정', icon: CalendarDays, match: ['/schedules', '/certs'] },
  { href: '/study', label: '내 학습', icon: BookOpen, match: ['/study', '/exams', '/attempts'] },
  { href: '/guide', label: '안내', icon: CircleHelp, match: ['/guide'] },
];

function isActive(pathname: string, item: NavItem): boolean {
  return item.match.some((m) => (m === '/' ? pathname === '/' : pathname === m || pathname.startsWith(`${m}/`)));
}

/**
 * Top bar (desktop) and bottom tab bar (phones). The bottom bar's 더보기 opens a small menu for settings, admin and
 * sign-out, so the bar keeps five items.
 */
export function AppNav({ user }: { user: NavUser | null }) {
  const pathname = usePathname() ?? '/';
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur print:hidden" data-print-hide>
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 md:h-16">
          <Brand />

          <nav aria-label="주 메뉴" className="hidden items-center gap-1 md:flex">
            {MAIN_ITEMS.map((item) => {
              const active = isActive(pathname, item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`rounded-[10px] px-3 py-2 text-[15px] font-medium whitespace-nowrap ${FOCUS_RING} ${
                    active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {user ? (
              <>
                <Link
                  href="/settings"
                  className={`hidden rounded-[10px] px-3 py-2 text-[15px] font-medium text-slate-600 whitespace-nowrap hover:bg-slate-100 hover:text-slate-900 md:inline-flex ${FOCUS_RING}`}
                >
                  설정
                </Link>
                {user.isAdmin && (
                  <Link
                    href="/admin"
                    className={`hidden rounded-[10px] px-3 py-2 text-[15px] font-medium text-slate-600 whitespace-nowrap hover:bg-slate-100 hover:text-slate-900 md:inline-flex ${FOCUS_RING}`}
                  >
                    관리
                  </Link>
                )}
                <span className="hidden flex-col items-end leading-tight md:flex">
                  <span className="text-sm font-semibold text-slate-900" data-testid="current-user">
                    {user.name}
                  </span>
                  <span className="max-w-[14rem] truncate text-xs text-slate-500" title={user.email}>
                    {user.email}
                  </span>
                </span>
                <span className="hidden md:inline-flex">
                  <SignOutButton />
                </span>
                {/* Phones: the name only, the rest is in 더보기. */}
                <span className="text-sm font-semibold text-slate-900 md:hidden" data-testid="current-user-mobile">
                  {user.name}
                </span>
              </>
            ) : (
              <>
                <Link
                  href="/sign-in"
                  className={`hidden rounded-[10px] px-3 py-2 text-[15px] font-medium text-slate-600 whitespace-nowrap hover:bg-slate-100 md:inline-flex ${FOCUS_RING}`}
                >
                  로그인
                </Link>
                <Link href="/sign-up" className={buttonClass('primary', 'sm')}>
                  회원가입
                </Link>
                <Link
                  href="/sign-in"
                  className={`inline-flex h-8 items-center rounded-[10px] px-2 text-[13px] font-medium text-slate-700 whitespace-nowrap md:hidden ${FOCUS_RING}`}
                >
                  로그인
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <nav
        aria-label="하단 메뉴"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden print:hidden"
        data-print-hide
      >
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {MAIN_ITEMS.map((item) => {
            const active = isActive(pathname, item);
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex h-16 flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap ${FOCUS_RING} ${
                    active ? 'text-indigo-700' : 'text-slate-500'
                  }`}
                >
                  <Icon aria-hidden="true" className="h-5 w-5" strokeWidth={active ? 2.4 : 2} />
                  {item.label}
                </Link>
              </li>
            );
          })}
          <li>
            <details className="group relative h-full">
              <summary
                className={`flex h-16 cursor-pointer list-none flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap text-slate-500 [&::-webkit-details-marker]:hidden ${FOCUS_RING} rounded-none`}
              >
                <MoreHorizontal aria-hidden="true" className="h-5 w-5" />
                더보기
              </summary>
              <div className="absolute bottom-16 right-2 w-48 overflow-hidden rounded-2xl border border-slate-200 bg-white py-1 shadow-lg">
                {user ? (
                  <>
                    <p className="truncate px-4 py-2 text-xs text-slate-500" title={user.email}>
                      {user.name}
                    </p>
                    <MenuLink href="/settings" icon={Settings} label="설정" />
                    {user.isAdmin && <MenuLink href="/admin" icon={ShieldCheck} label="관리" />}
                    <div className="px-2 pt-1">
                      <SignOutButton />
                    </div>
                  </>
                ) : (
                  <MenuLink href="/sign-in" icon={LogIn} label="로그인" />
                )}
              </div>
            </details>
          </li>
        </ul>
      </nav>
    </>
  );
}

function Brand() {
  return (
    <Link href="/" className={`inline-flex items-center gap-2 rounded-[10px] ${FOCUS_RING}`} aria-label="CertiHelp 홈">
      <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-indigo-600 text-white">
        <CalendarDays aria-hidden="true" className="h-4.5 w-4.5" strokeWidth={2.2} />
      </span>
      <span className="text-[17px] font-bold tracking-tight text-slate-900">CertiHelp</span>
    </Link>
  );
}

function MenuLink({ href, icon: Icon, label }: { href: string; icon: typeof Settings; label: string }) {
  return (
    <Link href={href} className={`flex items-center gap-2.5 px-4 py-2.5 text-[15px] text-slate-800 hover:bg-slate-50 ${FOCUS_RING}`}>
      <Icon aria-hidden="true" className="h-4 w-4 text-slate-500" />
      {label}
    </Link>
  );
}

