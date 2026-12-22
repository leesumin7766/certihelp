import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import {
  E2E_ADMIN,
  E2E_BASE_URL,
  E2E_DB_URL,
  E2E_GOOGLE_CLIENT_ID,
  E2E_GOOGLE_CLIENT_SECRET,
  E2E_LISTED_LINKED,
  E2E_LISTED_UNVERIFIED,
  E2E_STORAGE_STATE,
  MOCK_ANTHROPIC_PORT,
  MOCK_ANTHROPIC_URL,
} from './e2e/paths';

const appDir = fileURLToPath(new URL('.', import.meta.url));

const PORT = 3100;

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  // CI keeps an HTML report (uploaded by the workflow when a run fails); local runs print the list only.
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: E2E_BASE_URL,
    trace: 'off',
    // Created by globalSetup: every spec starts signed in as the E2E user (tests that need signed-out state override it).
    storageState: E2E_STORAGE_STATE,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node e2e/mock-anthropic.mjs',
      cwd: appDir,
      url: `${MOCK_ANTHROPIC_URL}/__health`,
      env: { MOCK_ANTHROPIC_PORT: String(MOCK_ANTHROPIC_PORT) },
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: `node e2e/reset-db.mjs && npm run build && npx next start -p ${PORT}`,
      cwd: appDir,
      url: `http://localhost:${PORT}`,
      // BYOK tests call the mock instead of api.anthropic.com.
      env: {
        CERTIHELP_DB_URL: E2E_DB_URL,
        ANTHROPIC_BASE_URL: MOCK_ANTHROPIC_URL,
        BETTER_AUTH_URL: E2E_BASE_URL,
        // The E2E admin becomes an admin once its email is verified and it signs in (global-setup does that). The
        // listed unverified account must stay a user (TC-ADMIN-04). The E2E user is not listed.
        ADMIN_EMAILS: `${E2E_ADMIN.email},${E2E_LISTED_UNVERIFIED.email},${E2E_LISTED_LINKED.email}`,
        // Google sign-in is switched on with dummy values, so the buttons render. Specs stop at accounts.google.com.
        GOOGLE_CLIENT_ID: E2E_GOOGLE_CLIENT_ID,
        GOOGLE_CLIENT_SECRET: E2E_GOOGLE_CLIENT_SECRET,
        BETTER_AUTH_SECRET: 'certihelp-e2e-secret-used-only-by-playwright-runs',
        // The question bank imports this fixture set (TC-BANK), not the real seed folder.
        CERTIHELP_SEED_DIR: fileURLToPath(new URL('./e2e/fixtures/seed', import.meta.url)),
      },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
