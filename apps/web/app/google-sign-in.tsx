'use client';

import { useState } from 'react';
import { authClient } from '@/lib/auth-client';

/**
 * "Google로 계속하기" and the divider above the email form. Rendered only when the server says Google is configured
 * (`enabled`, a boolean from the page): with no GOOGLE_CLIENT_ID/SECRET the section renders nothing.
 *
 * callbackURL: where to go after Google sign-in (the safe `next` path). Inside a remote-MCP OAuth flow the server
 * resumes that flow on the callback instead (the signed oauth_query is added to this request by oauthProviderClient).
 * errorCallbackURL: this page again, so the error message can be shown (see AuthForm).
 */
export function GoogleSignInSection({
  enabled,
  callbackURL,
  errorCallbackURL,
}: {
  enabled: boolean;
  callbackURL: string;
  errorCallbackURL: string;
}) {
  if (!enabled) return null;
  return (
    <div className="space-y-4">
      <GoogleSignInButton callbackURL={callbackURL} errorCallbackURL={errorCallbackURL} />
      <div className="flex items-center gap-3 text-xs text-slate-500" aria-hidden="true">
        <span className="h-px flex-1 bg-slate-200" />
        또는
        <span className="h-px flex-1 bg-slate-200" />
      </div>
    </div>
  );
}

export function GoogleSignInButton({ callbackURL, errorCallbackURL }: { callbackURL: string; errorCallbackURL: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    setPending(true);
    setError(null);
    // On success the client plugin sends the browser to Google (the response carries the authorization URL).
    const result = await authClient.signIn.social({ provider: 'google', callbackURL, errorCallbackURL });
    if (result.error) {
      setPending(false);
      setError('Google 로그인을 시작하지 못했습니다. 다시 시도하세요.');
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => void onClick()}
        disabled={pending}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-[10px] border border-slate-300 bg-white px-4 font-medium text-slate-800 shadow-sm hover:bg-slate-50 disabled:opacity-60"
        data-testid="google-sign-in"
      >
        <GoogleMark />
        Google로 계속하기
      </button>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z" />
    </svg>
  );
}
