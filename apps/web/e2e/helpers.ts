import { MOCK_ANTHROPIC_URL, E2E_DB_URL } from './paths';
import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { createClient } from '@libsql/client';

/** Unique display name so tests never see each other's data (the database is shared within a run). */
export function uniq(label: string): string {
  return `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export interface ExamRef {
  id: number;
  name: string;
}

export async function createExam(
  request: APIRequestContext,
  body: { name?: string; subjects?: string[]; timeLimitMin?: number; passScore?: number } = {},
): Promise<ExamRef> {
  const res = await request.post('/api/exams', {
    data: { name: uniq('시험'), subjects: [], timeLimitMin: 60, passScore: 60, ...body },
  });
  expect(res.status(), await res.text()).toBe(201);
  const { exam } = await res.json();
  return { id: exam.id, name: exam.name };
}

export async function importQuestions(request: APIRequestContext, examId: number, questions: unknown[]) {
  const res = await request.post(`/api/exams/${examId}/questions`, { data: questions });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()) as { saved: number; rejected: { index: number; error: string }[] };
}

export function mcq(subject: string, question: string, choices: string[], answer: number, explanation = '') {
  return { subject, type: 'multiple_choice', question, choices, answer, explanation, difficulty: 'medium' };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Finds a choice button by its text (choice indexes are not stable across attempts). */
export function choiceByText(page: Page, text: string): Locator {
  return page.locator('[data-testid^="choice-"]').filter({ hasText: new RegExp(`^\\d+\\s*${escapeRegExp(text)}$`) });
}

export interface SummaryRef {
  id: number;
  title: string;
}

export async function createSummary(
  request: APIRequestContext,
  examId: number,
  body: { title: string; markdown: string },
): Promise<SummaryRef> {
  const res = await request.post(`/api/exams/${examId}/summaries`, { data: body });
  expect(res.status(), await res.text()).toBe(201);
  const { summary } = await res.json();
  return { id: summary.id, title: summary.title };
}

/** Stores a key through the real /settings form (the only place a user enters it). */
export async function saveApiKeyViaSettings(page: Page, apiKey: string, model?: string) {
  await page.goto('/settings');
  await page.getByTestId('api-key-input').fill(apiKey);
  if (model) await page.getByTestId('model-select').selectOption(model);
  await page.getByTestId('save-settings').click();
  await expect(page.getByTestId('settings-status')).toContainText('저장되었습니다');
}

export interface MockReply {
  status?: number;
  text?: string;
}

/** Sets what the mock Anthropic API answers next, and clears its recorded request. */
export async function setMockReply(request: APIRequestContext, reply: MockReply) {
  const res = await request.post(`${MOCK_ANTHROPIC_URL}/__set`, { data: reply });
  expect(res.ok()).toBeTruthy();
}

export interface MockRecordedRequest {
  path: string;
  headers: { 'x-api-key': string | null; 'anthropic-version': string | null; 'content-type': string | null };
  body: { model: string; max_tokens: number; system: string; messages: { role: string; content: string }[] };
}

/** The last /v1/messages request the mock received (null if none since the last setMockReply). */
export async function lastMockRequest(request: APIRequestContext): Promise<MockRecordedRequest | null> {
  const res = await request.get(`${MOCK_ANTHROPIC_URL}/__last`);
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as MockRecordedRequest | null;
}

/**
 * Creates an account through the real sign-up API. Sign-up is limited to 3 requests per 10 s per client IP (see the
 * `x-forwarded-for` header the specs send). A 429 waits for the window and tries again.
 */
export async function signUpViaApi(
  request: APIRequestContext,
  user: { name: string; email: string; password: string },
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const res = await request.post('/api/auth/sign-up/email', { data: user });
    if (res.status() !== 429 || attempt >= 4) {
      expect(res.ok(), await res.text()).toBeTruthy();
      return;
    }
    const retryAfter = Number(res.headers()['x-retry-after'] ?? 10);
    await new Promise((resolve) => setTimeout(resolve, (retryAfter + 0.5) * 1000));
  }
}

/**
 * Better Auth limits sign-in and sign-up to 3 requests per 10 s per client. Every browser sign-in in the E2E run waits
 * until 10.5 s have passed since the previous one, so the run stays inside that limit (one clock per worker).
 */
let lastSignInAt = 0;
export async function paceSignIn(): Promise<void> {
  const wait = lastSignInAt + 10_500 - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastSignInAt = Date.now();
}

/**
 * Signs in with email and password through the real API (the session cookies land in the request context). A 429
 * (sign-in limit: 3 per 10 s) waits and tries again, like signUpViaApi.
 */
export async function signInViaApi(request: APIRequestContext, user: { email: string; password: string }): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const res = await request.post('/api/auth/sign-in/email', { data: user });
    if (res.status() !== 429 || attempt >= 4) {
      expect(res.ok(), await res.text()).toBeTruthy();
      return;
    }
    const retryAfter = Number(res.headers()['x-retry-after'] ?? 10);
    await new Promise((resolve) => setTimeout(resolve, (retryAfter + 0.5) * 1000));
  }
}

/**
 * Marks an account's email as verified, the state a Google sign-in leaves it in (Better Auth copies Google's
 * email_verified claim). Test-only write to the E2E database file that the web server also uses.
 */
export async function markEmailVerified(email: string): Promise<void> {
  const db = createClient({ url: E2E_DB_URL, intMode: 'number' });
  try {
    const res = await db.execute({
      sql: 'UPDATE "user" SET "emailVerified" = 1 WHERE lower(email) = lower(?)',
      args: [email],
    });
    expect(Number(res.rowsAffected), `no account for ${email}`).toBe(1);
  } finally {
    db.close();
  }
}

/** The role stored for an account (read straight from the database). */
export async function roleInDatabase(email: string): Promise<string | null> {
  const db = createClient({ url: E2E_DB_URL, intMode: 'number' });
  try {
    const res = await db.execute({ sql: 'SELECT role FROM "user" WHERE lower(email) = lower(?)', args: [email] });
    return (res.rows[0]?.role as string | null | undefined) ?? null;
  } finally {
    db.close();
  }
}
