/**
 * Korean messages for Better Auth errors, shown under the sign-in and sign-up forms. Pure (no React), so it is unit-tested.
 */

export const AUTH_MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: '이메일 또는 비밀번호가 올바르지 않습니다.',
  USER_ALREADY_EXISTS: '이미 가입된 이메일입니다. 로그인해 주세요.',
  INVALID_EMAIL: '이메일 형식이 올바르지 않습니다.',
  PASSWORD_TOO_SHORT: '비밀번호는 8자 이상이어야 합니다.',
};

export const AUTH_FALLBACK = '요청을 처리하지 못했습니다. 다시 시도하세요.';

/**
 * Message for a failed sign-in or sign-up. `INVALID_ORIGIN` means the page was opened on a host Better Auth does not trust
 * (a Vercel deployment or branch URL): the message names the canonical origin the server passed to the page.
 */
export function authErrorMessage(
  error: { code?: string; message?: string } | null | undefined,
  canonicalOrigin: string,
): string {
  if (error?.code === 'INVALID_ORIGIN') {
    return `이 주소에서는 로그인할 수 없습니다. ${canonicalOrigin} 에서 다시 시도하세요.`;
  }
  return AUTH_MESSAGES[error?.code ?? ''] ?? error?.message ?? AUTH_FALLBACK;
}
