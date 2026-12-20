import { expect, test } from '@playwright/test';
import { createClient } from '@libsql/client';
import { E2E_BASE_URL, E2E_DB_URL, E2E_LISTED_LINKED, E2E_LISTED_UNVERIFIED } from './paths';
import { markEmailVerified, paceSignIn, roleInDatabase, signInViaApi, signUpViaApi } from './helpers';

// The account's email is in ADMIN_EMAILS (playwright.config.ts). The rule: admin only when the email is VERIFIED.
// The two tests run in order and share the account: 04 signs up with a password (unverified), 05 verifies the email
// (what a Google sign-in does) and signs in again.
test.use({
  storageState: { cookies: [], origins: [] },
  extraHTTPHeaders: { origin: E2E_BASE_URL, 'x-forwarded-for': '10.0.6.4' },
});

test.describe.serial('TC-ADMIN-04/05 ADMIN_EMAILS is applied only to verified emails', () => {
  test('TC-ADMIN-04 an unverified email/password account on the list stays a user, also after sign-in', async ({ request }) => {
    await signUpViaApi(request, { ...E2E_LISTED_UNVERIFIED });
    expect(await roleInDatabase(E2E_LISTED_UNVERIFIED.email)).toBe('user');

    await paceSignIn();
    await signInViaApi(request, { email: E2E_LISTED_UNVERIFIED.email, password: E2E_LISTED_UNVERIFIED.password });
    expect(await roleInDatabase(E2E_LISTED_UNVERIFIED.email)).toBe('user');
    expect((await request.get('/api/admin/users')).status()).toBe(403);
  });

  test('TC-ADMIN-05 once the email is verified, the next sign-in (session creation) makes the listed account an admin', async ({ request }) => {
    await markEmailVerified(E2E_LISTED_UNVERIFIED.email);
    // Still a user until a session is created: the rule runs at session creation, not on the next request.
    expect(await roleInDatabase(E2E_LISTED_UNVERIFIED.email)).toBe('user');

    await paceSignIn();
    await signInViaApi(request, { email: E2E_LISTED_UNVERIFIED.email, password: E2E_LISTED_UNVERIFIED.password });
    expect(await roleInDatabase(E2E_LISTED_UNVERIFIED.email)).toBe('admin');
    expect((await request.get('/api/admin/users')).status()).toBe(200);
  });

  test('TC-ADMIN-06 a password account that links Google is verified at its next sign-in and, if listed, becomes an admin', async ({ request }) => {
    await signUpViaApi(request, { ...E2E_LISTED_LINKED });
    expect(await roleInDatabase(E2E_LISTED_LINKED.email)).toBe('user');

    // The row a completed explicit link leaves behind (Google's account for this user). Written directly, because the
    // Google round trip cannot run in E2E. The sign-in below is real.
    const db = createClient({ url: E2E_DB_URL, intMode: 'number' });
    try {
      const now = new Date().toISOString();
      await db.execute({
        sql: `INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
              SELECT ?, ?, 'google', id, ?, ? FROM "user" WHERE lower(email) = lower(?)`,
        args: [`e2e-google-link-${Date.now()}`, `google-sub-${Date.now()}`, now, now, E2E_LISTED_LINKED.email],
      });
    } finally {
      db.close();
    }

    await paceSignIn();
    await signInViaApi(request, { email: E2E_LISTED_LINKED.email, password: E2E_LISTED_LINKED.password });
    expect(await roleInDatabase(E2E_LISTED_LINKED.email)).toBe('admin');
  });
});
