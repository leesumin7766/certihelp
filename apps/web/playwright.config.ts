import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import {
  E2E_ADMIN,
  E2E_BASE_URL,
  E2E_DB_URL,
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
        // The E2E admin signs up as an admin (ADMIN_EMAILS); the E2E user signs up as a plain user.
        ADMIN_EMAILS: E2E_ADMIN.email,
        BETTER_AUTH_SECRET: 'certihelp-e2e-secret-used-only-by-playwright-runs',
      },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
