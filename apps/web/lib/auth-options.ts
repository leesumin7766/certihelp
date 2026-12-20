/**
 * Pure parts of the Better Auth configuration (no database, no `server-only`), so the rules can be unit-tested.
 * lib/auth.ts uses these values when it builds the instance.
 */
import type { BetterAuthOptions } from 'better-auth';
import { isListedAdminEmail } from '@certihelp/core';
import { GOOGLE_SCOPES, type GoogleOAuthConfig } from './google';

type SocialProviders = NonNullable<BetterAuthOptions['socialProviders']>;

/**
 * Account linking (Better Auth `account.accountLinking`, option reference: @better-auth/core types/init-options.d.mts).
 * - disableImplicitLinking: a Google sign-in never merges into an existing account on sign-in. When the email already
 *   has a password account, the callback fails with error=account_not_linked (the sign-in page explains it).
 * - Explicit linking (a signed-in user clicks "Google 계정 연결" in /settings) still works; it requires Google's
 *   email to equal the account's email (allowDifferentEmails stays false).
 * - trustedProviders is not set: it only matters for implicit linking, which is off.
 */
export const ACCOUNT_LINKING_OPTIONS = {
  enabled: true,
  disableImplicitLinking: true,
  allowDifferentEmails: false,
} as const;

/**
 * Better Auth `socialProviders`. Empty without Google configuration, so there is no provider and no button.
 * The callback URL Google must have is `${publicOrigin()}/api/auth/callback/google` (Better Auth's `/callback/<id>`
 * under the `/api/auth` base path).
 */
export function socialProvidersFor(google: GoogleOAuthConfig | null): SocialProviders {
  if (!google) return {};
  return {
    google: {
      clientId: google.clientId,
      clientSecret: google.clientSecret,
      // The default scopes are the same three; listed explicitly so the request does not depend on library defaults.
      disableDefaultScope: true,
      scope: [...GOOGLE_SCOPES],
    },
  };
}

/**
 * Role for a NEW account (user.create before-hook). 'admin' only when the email is listed AND verified. Google sign-ups
 * come with a verified email; email/password sign-ups do not, so they stay 'user' even when listed.
 */
export function adminRoleForNewUser(
  user: { email: string; emailVerified: boolean },
  adminEmails: readonly string[],
): 'admin' | null {
  if (!isListedAdminEmail(user.email, adminEmails)) return null;
  return user.emailVerified ? 'admin' : null;
}
