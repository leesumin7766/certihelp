import { expect, type Page } from '@playwright/test';
import { createClient } from '@libsql/client';
import { E2E_BASE_URL, E2E_DB_URL, E2E_GOOGLE_CLIENT_ID } from './paths';

/** The callback Google must redirect to (Better Auth: <origin>/api/auth/callback/google). */
export const GOOGLE_REDIRECT_URI = `${E2E_BASE_URL}/api/auth/callback/google`;

/**
 * Runs an action that starts Google sign-in or account linking, and returns the URL the browser is sent to
 * (accounts.google.com). Google is never loaded: the navigation is answered with an empty stub page.
 */
export async function captureGoogleNavigation(page: Page, action: () => Promise<unknown>): Promise<URL> {
  await page.route('https://accounts.google.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Google stub</title>' }),
  );
  const navigation = page.waitForRequest((req) => req.url().startsWith('https://accounts.google.com/'), {
    timeout: 15_000,
  });
  await action();
  return new URL((await navigation).url());
}

/** Checks the parts of Google's authorize request that CertiHelp controls. */
export function expectGoogleAuthorizeUrl(url: URL) {
  expect(`${url.origin}${url.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
  expect(url.searchParams.get('client_id')).toBe(E2E_GOOGLE_CLIENT_ID);
  expect(url.searchParams.get('redirect_uri')).toBe(GOOGLE_REDIRECT_URI);
  expect(url.searchParams.get('response_type')).toBe('code');
  const scopes = (url.searchParams.get('scope') ?? '').split(' ');
  expect(scopes).toEqual(expect.arrayContaining(['openid', 'email', 'profile']));
  expect(url.searchParams.get('state')).toBeTruthy();
  // Better Auth's Google provider always sends PKCE.
  expect(url.searchParams.get('code_challenge')).toBeTruthy();
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
}

/** The stored value of an OAuth state row (Better Auth keeps state in `verification`, identifier auth-state:<state>). */
export async function oauthStateValue(state: string): Promise<string | null> {
  const db = createClient({ url: E2E_DB_URL, intMode: 'number' });
  try {
    const res = await db.execute({
      sql: 'SELECT value FROM verification WHERE identifier = ?',
      args: [`auth-state:${state}`],
    });
    return (res.rows[0]?.value as string | undefined) ?? null;
  } finally {
    db.close();
  }
}
