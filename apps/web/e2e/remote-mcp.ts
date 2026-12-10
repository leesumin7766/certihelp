import { createHash, randomBytes } from 'node:crypto';
import { expect, request as playwrightRequest, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { createExam, openDb } from '@certihelp/core';
import { createTestUser } from '@certihelp/core/testing';
import { E2E_BASE_URL, E2E_DB_URL, E2E_USER } from './paths';

/** Remote MCP endpoint and the OAuth client redirect used by the TC-REMOTE specs. Nothing listens on the callback:
 * the browser's request to it is intercepted and its URL captured. */
export const MCP_URL = `${E2E_BASE_URL}/api/mcp`;
export const MCP_RESOURCE = MCP_URL;
export const REDIRECT_URI = 'http://localhost:3299/callback';

function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** PKCE pair (RFC 7636, S256). */
export function pkcePair() {
  const verifier = base64url(randomBytes(48));
  const challenge = base64url(createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

/**
 * A client without cookies, like claude.ai's backend: the OAuth endpoints must not see the E2E user's session.
 * Playwright's client sends Fetch Metadata headers, which Better Auth checks for Origin, so the app's own origin
 * (a trusted origin) is set explicitly.
 */
export function connectorApi(): Promise<APIRequestContext> {
  return playwrightRequest.newContext({ baseURL: E2E_BASE_URL, extraHTTPHeaders: { origin: E2E_BASE_URL } });
}

/** Registers a public client the way claude.ai does: dynamic client registration with no session. */
export async function registerPublicClient(clientName: string): Promise<string> {
  const api = await connectorApi();
  try {
    const res = await api.post('/api/auth/oauth2/register', {
      data: {
        client_name: clientName,
        redirect_uris: [REDIRECT_URI],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        scope: 'openid profile email offline_access',
      },
    });
    expect(res.status(), await res.text()).toBe(201);
    return (await res.json()).client_id as string;
  } finally {
    await api.dispose();
  }
}

export function authorizeUrl(clientId: string, challenge: string, state: string): string {
  const url = new URL(`${E2E_BASE_URL}/api/auth/oauth2/authorize`);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: 'openid profile email offline_access',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: MCP_RESOURCE,
  }).toString();
  return url.toString();
}

/** Better Auth limits sign-in and sign-up to 3 requests per 10 s per client. Each browser sign-in in this file waits
 * until 10.5 s have passed since the previous one, so the E2E run stays inside that limit. */
let lastSignInAt = 0;
async function paceSignIns(): Promise<void> {
  const wait = lastSignInAt + 10_500 - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastSignInAt = Date.now();
}

export interface Callback {
  url: URL;
  code: string | null;
  state: string | null;
  error: string | null;
}

/**
 * Opens the authorize URL in a browser that is NOT signed in, follows the sign-in and consent pages, and returns
 * the redirect the client receives (the callback URL with code/state or error).
 */
export async function runAuthorization(
  browser: Browser,
  opts: { clientId: string; clientName: string; challenge: string; state: string; decision: 'allow' | 'deny' },
): Promise<Callback> {
  await paceSignIns();
  const context = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: { cookies: [], origins: [] } });
  try {
    const page: Page = await context.newPage();
    let captured: URL | undefined;
    await page.route(
      (url) => url.toString().startsWith(REDIRECT_URI),
      async (route) => {
        captured ??= new URL(route.request().url());
        await route.fulfill({ status: 200, contentType: 'text/plain', body: 'callback captured' });
      },
    );

    await page.goto(authorizeUrl(opts.clientId, opts.challenge, opts.state));
    // Not signed in: the authorize endpoint sends the user to the sign-in page, keeping the signed OAuth query.
    await expect(page).toHaveURL(/\/sign-in\?/);
    await page.getByLabel('이메일', { exact: true }).fill(E2E_USER.email);
    await page.getByLabel('비밀번호 (8자 이상)', { exact: true }).fill(E2E_USER.password);
    await page.getByRole('button', { name: '로그인' }).click();

    // After sign-in the same OAuth request continues on the consent page.
    await expect(page).toHaveURL(/\/consent\?/);
    await expect(page.getByText('CertiHelp 시험 데이터에 접근하려고 합니다.')).toBeVisible();
    // The consent page names the registered client, so the user knows what they are allowing.
    await expect(page.getByText(opts.clientName, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: opts.decision === 'allow' ? '허용' : '거부' }).click();

    await expect.poll(() => captured, { timeout: 15_000 }).toBeDefined();
    const url = captured!;
    return {
      url,
      code: url.searchParams.get('code'),
      state: url.searchParams.get('state'),
      error: url.searchParams.get('error'),
    };
  } finally {
    await context.close();
  }
}

export interface TokenSet {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  token_type: string;
  expires_in?: number;
  scope?: string;
}

/** Exchanges an authorization code at the token endpoint (PKCE, resource bound to the MCP endpoint). */
export async function exchangeCode(opts: { code: string; verifier: string; clientId: string }): Promise<TokenSet> {
  const api = await connectorApi();
  try {
    const res = await api.post('/api/auth/oauth2/token', {
      form: {
        grant_type: 'authorization_code',
        code: opts.code,
        redirect_uri: REDIRECT_URI,
        client_id: opts.clientId,
        code_verifier: opts.verifier,
        resource: MCP_RESOURCE,
      },
    });
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as TokenSet;
  } finally {
    await api.dispose();
  }
}

/** Full OAuth flow for the E2E user: register, authorize (sign in and allow), exchange. */
export async function obtainAccessToken(browser: Browser, clientName = 'E2E 커넥터'): Promise<TokenSet> {
  const clientId = await registerPublicClient(clientName);
  const { verifier, challenge } = pkcePair();
  const state = base64url(randomBytes(16));
  const callback = await runAuthorization(browser, { clientId, clientName, challenge, state, decision: 'allow' });
  expect(callback.error).toBeNull();
  expect(callback.state).toBe(state);
  expect(callback.code).toBeTruthy();
  return exchangeCode({ code: callback.code!, verifier, clientId });
}

let shared: Promise<TokenSet> | undefined;
/** One connector token shared by the specs that only need an authorized client (one sign-in instead of several). */
export function sharedAccessToken(browser: Browser): Promise<TokenSet> {
  shared ??= obtainAccessToken(browser, 'E2E 공용 커넥터');
  return shared;
}

/** An exam owned by a second account (inserted directly, so it does not count against the sign-up limit). */
export async function createForeignExam(name: string): Promise<void> {
  const db = await openDb({ url: E2E_DB_URL });
  try {
    const userId = await createTestUser(db, `remote-other-${Date.now().toString(36)}@certihelp.test`, '원격 다른 사용자');
    await createExam(db, userId, { name, subjects: [], timeLimitMin: 60, passScore: 60 });
  } finally {
    db.close();
  }
}
