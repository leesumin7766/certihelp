'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { authClient } from '@/lib/auth-client';
import { googleErrorMessage } from '@/lib/google';
import { GoogleSignInSection } from './google-sign-in';

type Mode = 'sign-in' | 'sign-up';

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: '이메일 또는 비밀번호가 올바르지 않습니다.',
  USER_ALREADY_EXISTS: '이미 가입된 이메일입니다. 로그인해 주세요.',
  INVALID_EMAIL: '이메일 형식이 올바르지 않습니다.',
  PASSWORD_TOO_SHORT: '비밀번호는 8자 이상이어야 합니다.',
};

const FALLBACK = '요청을 처리하지 못했습니다. 다시 시도하세요.';

export function AuthForm({ mode, next, googleEnabled }: { mode: Mode; next: string; googleEnabled: boolean }) {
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
      setError(MESSAGES[result.error.code ?? ''] ?? result.error.message ?? FALLBACK);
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
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-bold">{isSignUp ? '회원가입' : '로그인'}</h1>
      {googleError && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="google-error">
          {googleError}
        </p>
      )}
      <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <GoogleSignInSection enabled={googleEnabled} callbackURL={next} errorCallbackURL={thisPage} />
        <form onSubmit={onSubmit} className="space-y-4">
          {isSignUp && (
            <label className="block space-y-1 text-sm">
              <span className="font-medium">이름</span>
              <input
                name="name"
                required
                autoComplete="name"
                className="w-full rounded-md border border-slate-300 px-3 py-2"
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
              className="w-full rounded-md border border-slate-300 px-3 py-2"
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
              className="w-full rounded-md border border-slate-300 px-3 py-2"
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
            className="w-full rounded-md bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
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
