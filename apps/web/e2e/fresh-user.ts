import { createClient } from '@libsql/client';
import { expect, request, type Browser, type BrowserContext } from '@playwright/test';
import { E2E_BASE_URL, E2E_DB_URL } from './paths';
import { signUpViaApi } from './helpers';

/**
 * A new account of its own (sign-up through the real API), with a browser context signed in as it. Specs that depend on
 * "the nearest goal" or on a study space's history use one, so other specs' goals do not change what they see.
 */
export async function freshUser(browser: Browser, ip: string): Promise<{ ctx: BrowserContext; email: string }> {
  const tag = Math.random().toString(36).slice(2, 10);
  const user = { name: `수험 ${tag}`, email: `fresh-${tag}@certihelp.test`, password: 'fresh-password-123' };
  const api = await request.newContext({ baseURL: E2E_BASE_URL, extraHTTPHeaders: { origin: E2E_BASE_URL, 'x-forwarded-for': ip } });
  try {
    await signUpViaApi(api, user);
    const storageState = await api.storageState();
    const ctx = await browser.newContext({ baseURL: E2E_BASE_URL, storageState, extraHTTPHeaders: { 'x-forwarded-for': ip } });
    return { ctx, email: user.email };
  } finally {
    await api.dispose();
  }
}

/** Test-only write (and read) of the E2E database file, the same way markEmailVerified works. */
export async function dbQuery(sql: string, args: (string | number | null)[] = []): Promise<Record<string, unknown>[]> {
  const db = createClient({ url: E2E_DB_URL, intMode: 'number' });
  try {
    const r = await db.execute({ sql, args });
    return r.rows.map((row) => ({ ...row }));
  } finally {
    db.close();
  }
}

/** The Seoul date `n` days from today as an ISO instant at 12:00 (for backdating an answer to a given day). */
export function seoulNoonIso(date: string): string {
  return new Date(`${date}T12:00:00+09:00`).toISOString();
}

/** Answers every question of an attempt (choice 0) through the attempt API, then finishes it. */
export async function answerAllAndFinish(
  ctx: BrowserContext,
  attemptId: number,
  questionIds: number[],
  selected: number = 0,
): Promise<void> {
  for (const questionId of questionIds) {
    const res = await ctx.request.post(`/api/attempts/${attemptId}/answers`, { data: { questionId, selected } });
    expect(res.ok(), await res.text()).toBeTruthy();
  }
  const fin = await ctx.request.post(`/api/attempts/${attemptId}/finish`);
  expect(fin.ok(), await fin.text()).toBeTruthy();
}
