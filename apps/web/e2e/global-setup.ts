import { execFileSync } from 'node:child_process';
import { request } from '@playwright/test';
import { E2E_ADMIN, E2E_ADMIN_STORAGE_STATE, E2E_BASE_URL, E2E_STORAGE_STATE, E2E_USER, REPO_ROOT } from './paths';
import { markEmailVerified, signInViaApi, signUpViaApi } from './helpers';

export default async function globalSetup() {
  // TC-WEB-08 drives the real MCP server, so make sure its bundle is current.
  // (The database is reset by reset-db.mjs, which runs before the web server starts, and the web server is up
  // by the time this runs, so the test user can be created through the real sign-up API.)
  execFileSync('npm', ['run', 'build', '-w', '@certihelp/mcp'], { cwd: REPO_ROOT, stdio: 'inherit' });

  // Each account gets its own context, so the user and the admin cookies are saved to separate files.
  const headers = { origin: E2E_BASE_URL, 'x-forwarded-for': '10.0.0.1' };
  const user = await request.newContext({ baseURL: E2E_BASE_URL, extraHTTPHeaders: headers });
  await signUpViaApi(user, { ...E2E_USER });
  await user.storageState({ path: E2E_STORAGE_STATE });
  await user.dispose();

  // The admin: sign-up leaves an email/password account unverified, so it is a plain user (ADMIN_EMAILS only promotes
  // verified emails). The email is then verified, as a Google sign-in would do, and the account signs in again. That
  // session is created with the verified email, so the session-time rule makes it an admin (TC-ADMIN-05 covers the rule).
  const admin = await request.newContext({ baseURL: E2E_BASE_URL, extraHTTPHeaders: headers });
  await signUpViaApi(admin, { ...E2E_ADMIN });
  await markEmailVerified(E2E_ADMIN.email);
  await signInViaApi(admin, { email: E2E_ADMIN.email, password: E2E_ADMIN.password });
  await admin.storageState({ path: E2E_ADMIN_STORAGE_STATE });
  await admin.dispose();
}
