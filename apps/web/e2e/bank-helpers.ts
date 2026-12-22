import { createClient } from '@libsql/client';
import { expect, request, type APIRequestContext } from '@playwright/test';
import { E2E_ADMIN_STORAGE_STATE, E2E_BASE_URL, E2E_DB_URL } from './paths';

/** Marks the fixture questions so specs find only their own bank rows. */
export const BANK_TAG = 'E2E 공용';
export const CERT_SLUG = 'info-processing-engineer';
export const SEED_VERSION = 1;

/** Certification id, read from the E2E database (the test-only write path used by other helpers). */
export async function certIdBySlug(slug: string = CERT_SLUG): Promise<number> {
  const db = createClient({ url: E2E_DB_URL, intMode: 'number' });
  try {
    const r = await db.execute({ sql: 'SELECT id FROM certifications WHERE slug = ?', args: [slug] });
    if (r.rows.length === 0) throw new Error(`no certification ${slug}`);
    return Number(r.rows[0].id);
  } finally {
    db.close();
  }
}

/** An API context signed in as the E2E admin. */
export async function adminApi(ip: string): Promise<APIRequestContext> {
  return request.newContext({
    baseURL: E2E_BASE_URL,
    storageState: E2E_ADMIN_STORAGE_STATE,
    extraHTTPHeaders: { origin: E2E_BASE_URL, 'x-forwarded-for': ip },
  });
}

interface BankRow {
  id: number;
  question: string;
  status: 'draft' | 'published' | 'hidden';
}

/** The fixture questions in the bank (all statuses). */
export async function fixtureRows(api: APIRequestContext, certId: number): Promise<BankRow[]> {
  const res = await api.get(`/api/admin/bank?certId=${certId}&q=${encodeURIComponent(BANK_TAG)}`);
  expect(res.ok(), await res.text()).toBeTruthy();
  const json = (await res.json()) as { questions: BankRow[] };
  return json.questions;
}

/** Sets the status of the given bank questions through the admin API. */
export async function setStatus(api: APIRequestContext, ids: number[], status: 'draft' | 'published' | 'hidden') {
  if (ids.length === 0) return;
  const res = await api.post('/api/admin/bank/status', { data: { ids, status } });
  expect(res.ok(), await res.text()).toBeTruthy();
}

/**
 * Makes sure the fixture set is imported and its five questions are published, through the admin API. Idempotent.
 * Returns the bank questions (published) so specs can use their ids.
 */
export async function ensureBankPublished(ip: string): Promise<BankRow[]> {
  const api = await adminApi(ip);
  try {
    const certId = await certIdBySlug();
    const imp = await api.post('/api/admin/bank/import', { data: { seedCert: CERT_SLUG, version: SEED_VERSION } });
    expect(imp.ok(), await imp.text()).toBeTruthy();
    const rows = await fixtureRows(api, certId);
    await setStatus(
      api,
      rows.filter((r) => r.status !== 'published').map((r) => r.id),
      'published',
    );
    return (await fixtureRows(api, certId)).filter((r) => r.status === 'published');
  } finally {
    await api.dispose();
  }
}

/** Hides every fixture question (cleanup: later specs must not see the shared bank). */
export async function hideFixtures(ip: string): Promise<void> {
  const api = await adminApi(ip);
  try {
    const certId = await certIdBySlug();
    const rows = await fixtureRows(api, certId);
    await setStatus(api, rows.filter((r) => r.status === 'published').map((r) => r.id), 'hidden');
  } finally {
    await api.dispose();
  }
}
