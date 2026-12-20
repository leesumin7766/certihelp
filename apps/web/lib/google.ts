/**
 * Google sign-in configuration. Google is on only when BOTH GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set: with
 * neither, there is no provider, no button, and the rest of the app works as before.
 *
 * Nothing here reads the environment at import time. The server reads it when it needs it (auth instance, pages);
 * client components only receive a boolean and the error-message map, never the secret.
 */

/** Scopes asked from Google: OpenID Connect identity, the email address and the basic profile (name). */
export const GOOGLE_SCOPES = ['openid', 'email', 'profile'] as const;

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
}

/** The Google OAuth client, or null when either value is missing or blank. */
export function googleOAuthConfig(env: Record<string, string | undefined> = process.env): GoogleOAuthConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function isGoogleConfigured(env?: Record<string, string | undefined>): boolean {
  return googleOAuthConfig(env) !== null;
}

/**
 * Korean messages for the `error` query value Better Auth puts on the error callback URL (`/sign-in?error=...`).
 * `account_not_linked` is the implicit-linking refusal (see accountLinking in apps/web/lib/auth.ts).
 */
export const GOOGLE_ERROR_MESSAGES: Record<string, string> = {
  account_not_linked:
    '이미 이메일·비밀번호로 가입된 주소입니다. 이메일로 로그인한 뒤 설정에서 Google 계정을 연결하세요.',
  account_already_linked_to_different_user: '이 Google 계정은 이미 다른 CertiHelp 계정에 연결되어 있습니다.',
  email_does_not_match: '연결하려는 Google 계정의 이메일이 현재 계정의 이메일과 다릅니다.',
  email_not_verified: 'Google 계정의 이메일이 인증되지 않아 로그인할 수 없습니다.',
  unable_to_link_account: 'Google 계정을 연결하지 못했습니다. 다시 시도하세요.',
};

/** Korean text for an error code from a Google sign-in or link attempt. */
export function googleErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  return GOOGLE_ERROR_MESSAGES[code] ?? 'Google 로그인에 실패했습니다. 다시 시도하세요.';
}
