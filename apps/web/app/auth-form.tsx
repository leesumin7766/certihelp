'use client';

import Link from 'next/link';
import { CalendarDays } from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { authClient } from '@/lib/auth-client';
import { authErrorMessage } from '@/lib/auth-messages';
import { googleErrorMessage } from '@/lib/google';
import { GoogleSignInSection } from './google-sign-in';

type Mode = 'sign-in' | 'sign-up';

/** `canonicalOrigin` is the production address, from the server (shown when the host is not trusted). */
export function AuthForm({
  mode,
  next,
  googleEnabled,
  canonicalOrigin,
}: {
  mode: Mode;
  next: string;
  googleEnabled: boolean;
  canonicalOrigin: string;
}) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const isSignUp = mode === 'sign-up';

  // Keep the whole query (it may carry the signed OAuth request, and the Google callback needs it to resume the flow).
  // The Google error redirect returns here with `error=<code>`; that code is shown, not kept in the URL for retries.
  const query = searchParams.toString();
  const nextQuery = query ? `?${query}` : '';
  const withoutError = new URLSearchParams(query);
  withoutError.delete('error');
  const thisPage = `${pathname}${withoutError.toString() ? `?${withoutError.toString()}` : ''}`;
  const googleError = googleEnabled ? googleErrorMessage(searchParams.get('error')) : null;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    setPending(true);
    setError(null);
    const result = isSignUp
      ? await authClient.signUp.email({ email, password, name: String(form.get('name') ?? '').trim() })
      : await authClient.signIn.email({ email, password });
    setPending(false);
    if (result.error) {
      setError(authErrorMessage(result.error, canonicalOrigin));
      return;
    }
    // Inside an OAuth flow (remote MCP connector) the server answers with the next step: the consent page or the
    // client's redirect_uri. Follow it; otherwise continue to the requested page.
    const data = result.data as { redirect?: boolean; url?: string } | null;
    if (data?.redirect && data.url) {
      window.location.href = data.url;
      return;
    }
    // A full navigation, not router.replace(): the App Router may reuse RSC payloads prefetched while signed out
    // (the nav links prefetch "/", which redirects to /sign-in), so a client-side move would stay on this page.
    window.location.assign(next);
  }

  return (
    <div className="mx-auto max-w-sm space-y-6 pt-2 md:pt-8">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-indigo-600 text-white shadow-sm" aria-hidden="true">
          <CalendarDays className="h-5 w-5" strokeWidth={2.2} />
        </span>
        <h1 className="t-page text-slate-900">{isSignUp ? '회원가입' : '로그인'}</h1>
        <p className="t-meta">{isSignUp ? 'CertiHelp에서 목표 시험과 D-day를 관리하세요.' : '계정으로 로그인하고 학습을 이어가세요.'}</p>
      </div>
      {googleError && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="google-error">
          {googleError}
        </p>
      )}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <GoogleSignInSection enabled={googleEnabled} callbackURL={next} errorCallbackURL={thisPage} />
        <form onSubmit={onSubmit} className="space-y-4">
          {isSignUp && (
            <label className="block space-y-1 text-sm">
              <span className="font-medium">이름</span>
              <input
                name="name"
                required
                autoComplete="name"
                className="h-11 w-full rounded-[10px] border border-slate-300 bg-white px-3 text-[15px] focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
              />
            </label>
          )}
          <label className="block space-y-1 text-sm">
            <span className="font-medium">이메일</span>
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              className="h-11 w-full rounded-[10px] border border-slate-300 bg-white px-3 text-[15px] focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">비밀번호 (8자 이상)</span>
            <input
              name="password"
              type="password"
              required
              minLength={8}
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              className="h-11 w-full rounded-[10px] border border-slate-300 bg-white px-3 text-[15px] focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={pending}
            className="h-11 w-full rounded-[10px] bg-indigo-600 font-medium text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
          >
            {isSignUp ? '가입하기' : '로그인'}
          </button>
        </form>
      </div>
      <p className="text-center text-sm text-slate-600">
        {isSignUp ? (
          <>
            이미 계정이 있나요?{' '}
            <Link href={`/sign-in${nextQuery}`} className="font-medium text-indigo-700 hover:underline">
              로그인
            </Link>
          </>
        ) : (
          <>
            계정이 없나요?{' '}
            <Link href={`/sign-up${nextQuery}`} className="font-medium text-indigo-700 hover:underline">
              회원가입
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
