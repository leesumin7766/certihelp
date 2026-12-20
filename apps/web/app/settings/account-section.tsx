'use client';

import { useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { authClient } from '@/lib/auth-client';
import { googleErrorMessage } from '@/lib/google';

const inputClass =
  'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200';
const primaryButton =
  'rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50';

/** Better Auth error code -> Korean text. Anything else shows the server message or a generic line. */
const ERROR_KO: Record<string, string> = {
  INVALID_PASSWORD: '현재 비밀번호가 올바르지 않습니다.',
  PASSWORD_TOO_SHORT: '새 비밀번호는 8자 이상이어야 합니다.',
  PASSWORD_TOO_LONG: '비밀번호가 너무 깁니다.',
  // Deleting without a password (a Google-only account) needs a recent sign-in.
  SESSION_NOT_FRESH: '보안을 위해 다시 로그인한 뒤 계정을 삭제하세요.',
  SESSION_EXPIRED: '보안을 위해 다시 로그인한 뒤 계정을 삭제하세요.',
};

function koreanError(error: { code?: string; message?: string } | null, fallback: string): string {
  if (error?.code && ERROR_KO[error.code]) return ERROR_KO[error.code]!;
  return error?.message || fallback;
}

/**
 * The 계정 section of /settings: Google account link, change password, and delete the account.
 * hasPassword: the account has an email/password login (accounts created with Google have none, so the password form
 * is replaced by a note). googleEnabled: Google sign-in is configured on this deployment.
 */
export function AccountSection({
  email,
  hasPassword,
  googleEnabled,
  googleLinked,
}: {
  email: string;
  hasPassword: boolean;
  googleEnabled: boolean;
  googleLinked: boolean;
}) {
  return (
    <section aria-labelledby="account-heading" className="space-y-5">
      <h2 id="account-heading" className="text-xl font-bold">
        계정
      </h2>
      {googleEnabled && <GoogleLinkForm linked={googleLinked} />}
      {hasPassword ? (
        <PasswordForm />
      ) : (
        <p className="rounded-lg border border-slate-200 bg-white p-5 text-sm text-slate-600" data-testid="no-password">
          Google로 로그인한 계정은 비밀번호가 없습니다. 비밀번호 변경은 필요하지 않습니다.
        </p>
      )}
      <DeleteAccountForm email={email} hasPassword={hasPassword} />
    </section>
  );
}

/**
 * Explicit Google link for a signed-in account (linkSocial). The server refuses it when Google's email differs from
 * the account email, or when the Google account already belongs to another account. Errors come back on
 * /settings?error=<code> and are shown here.
 */
function GoogleLinkForm({ linked }: { linked: boolean }) {
  const searchParams = useSearchParams();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorFromRedirect = googleErrorMessage(searchParams.get('error'));
  const justLinked = searchParams.get('linked') === 'google';

  async function onLink() {
    setPending(true);
    setError(null);
    const res = await authClient.linkSocial({
      provider: 'google',
      callbackURL: '/settings?linked=google',
      errorCallbackURL: '/settings',
    });
    if (res.error) {
      setPending(false);
      setError(googleErrorMessage(res.error.code ?? 'unable_to_link_account') ?? '연결하지 못했습니다.');
    }
    // On success the browser is sent to Google by the client plugin, and returns to /settings?linked=google.
  }

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-5" data-testid="google-link">
      <h3 className="font-semibold text-slate-900">Google 계정</h3>
      {linked ? (
        <p className="text-sm font-medium text-emerald-700" data-testid="google-linked">
          연결됨
        </p>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            Google 계정을 연결하면 Google로 바로 로그인할 수 있습니다. Google 계정의 이메일이 이 계정의 이메일과 같아야 합니다.
          </p>
          <button
            type="button"
            onClick={() => void onLink()}
            disabled={pending}
            className={primaryButton}
            data-testid="google-link-button"
          >
            {pending ? '이동 중...' : 'Google 계정 연결'}
          </button>
        </>
      )}
      {justLinked && !error && !errorFromRedirect && (
        <p className="text-sm text-emerald-700" data-testid="google-link-status">
          Google 계정을 연결했습니다.
        </p>
      )}
      {(error || errorFromRedirect) && (
        <p role="alert" className="text-sm text-red-600" data-testid="google-link-error">
          {error ?? errorFromRedirect}
        </p>
      )}
    </div>
  );
}

function PasswordForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const currentPassword = String(data.get('currentPassword') ?? '');
    const newPassword = String(data.get('newPassword') ?? '');
    const confirm = String(data.get('confirm') ?? '');
    setError(null);
    setDone(false);
    if (newPassword.length < 8) return setError('새 비밀번호는 8자 이상이어야 합니다.');
    if (newPassword !== confirm) return setError('새 비밀번호가 일치하지 않습니다.');
    setPending(true);
    const res = await authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true });
    setPending(false);
    if (res.error) return setError(koreanError(res.error, '비밀번호를 변경하지 못했습니다.'));
    form.reset();
    setDone(true);
  }

  return (
    <form
      className="space-y-4 rounded-lg border border-slate-200 bg-white p-5"
      onSubmit={(e) => void onSubmit(e)}
      data-testid="password-form"
      autoComplete="off"
    >
      <h3 className="font-semibold text-slate-900">비밀번호 변경</h3>
      <div>
        <label htmlFor="current-password" className="block text-sm font-medium text-slate-700">
          현재 비밀번호
        </label>
        <input id="current-password" name="currentPassword" type="password" required autoComplete="current-password" className={inputClass} data-testid="current-password" />
      </div>
      <div>
        <label htmlFor="new-password" className="block text-sm font-medium text-slate-700">
          새 비밀번호 (8자 이상)
        </label>
        <input id="new-password" name="newPassword" type="password" required minLength={8} autoComplete="new-password" className={inputClass} data-testid="new-password" />
      </div>
      <div>
        <label htmlFor="confirm-password" className="block text-sm font-medium text-slate-700">
          새 비밀번호 확인
        </label>
        <input id="confirm-password" name="confirm" type="password" required minLength={8} autoComplete="new-password" className={inputClass} data-testid="confirm-password" />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600" data-testid="password-error">
          {error}
        </p>
      )}
      {done && (
        <p className="text-sm text-emerald-700" data-testid="password-status">
          비밀번호를 변경했습니다. 다른 기기의 로그인은 모두 해제되었습니다.
        </p>
      )}
      <button type="submit" disabled={pending} className={primaryButton} data-testid="password-save">
        {pending ? '변경 중...' : '비밀번호 변경'}
      </button>
    </form>
  );
}

function DeleteAccountForm({ email, hasPassword }: { email: string; hasPassword: boolean }) {
  const [open, setOpen] = useState(false);
  const [typedEmail, setTypedEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailMatches = typedEmail.trim().toLowerCase() === email.toLowerCase();

  async function onDelete() {
    setError(null);
    setPending(true);
    // Without a password (Google-only account) the server checks that the session is recent instead.
    const res = hasPassword ? await authClient.deleteUser({ password }) : await authClient.deleteUser({});
    if (res.error) {
      setPending(false);
      setError(koreanError(res.error, '계정을 삭제하지 못했습니다.'));
      return;
    }
    // Full navigation: the session cookie is gone, and the header must not keep showing the old user.
    window.location.assign('/sign-in');
  }

  return (
    <div className="space-y-4 rounded-lg border border-red-200 bg-white p-5" data-testid="delete-account">
      <h3 className="font-semibold text-red-800">계정 삭제</h3>
      <p className="text-sm text-slate-600">
        계정과 이 계정의 시험, 문제, 응시 기록, 요약본이 모두 삭제되며 되돌릴 수 없습니다.
      </p>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-md border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
          data-testid="delete-account-open"
        >
          계정 삭제
        </button>
      ) : (
        <div className="space-y-4" data-testid="delete-account-confirm">
          <div>
            <label htmlFor="delete-email" className="block text-sm font-medium text-slate-700">
              이메일 주소 입력 (<span className="font-mono">{email}</span>)
            </label>
            <input id="delete-email" value={typedEmail} onChange={(e) => setTypedEmail(e.target.value)} autoComplete="off" className={inputClass} data-testid="delete-email" />
          </div>
          {hasPassword ? (
            <div>
              <label htmlFor="delete-password" className="block text-sm font-medium text-slate-700">
                비밀번호
              </label>
              <input id="delete-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={inputClass} data-testid="delete-password" />
            </div>
          ) : (
            <p className="text-sm text-slate-600" data-testid="delete-no-password">
              Google로 로그인한 계정입니다. 비밀번호 대신 이메일 입력으로 삭제를 확인합니다. 로그인한 지 오래되었다면 다시 로그인하라는 안내가 나올 수 있습니다.
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-600" data-testid="delete-error">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!emailMatches || (hasPassword && password === '') || pending}
              onClick={() => void onDelete()}
              className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              data-testid="delete-account-confirm-button"
            >
              {pending ? '삭제 중...' : '영구 삭제'}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50">
              취소
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
