import { execFileSync } from 'node:child_process';
import { expect, request } from '@playwright/test';
import { E2E_BASE_URL, E2E_STORAGE_STATE, E2E_USER, REPO_ROOT } from './paths';

export default async function globalSetup() {
  // TC-WEB-08 drives the real MCP server, so make sure its bundle is current.
  // (The database is reset by reset-db.mjs, which runs before the web server starts, and the web server is up
  // by the time this runs, so the test user can be created through the real sign-up API.)
  execFileSync('npm', ['run', 'build', '-w', '@certihelp/mcp'], { cwd: REPO_ROOT, stdio: 'inherit' });

  const api = await request.newContext({ baseURL: E2E_BASE_URL, extraHTTPHeaders: { origin: E2E_BASE_URL } });
  const res = await api.post('/api/auth/sign-up/email', { data: { ...E2E_USER } });
  expect(res.ok(), await res.text()).toBeTruthy();
  await api.storageState({ path: E2E_STORAGE_STATE });
  await api.dispose();
}
