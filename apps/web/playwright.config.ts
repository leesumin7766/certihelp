import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { E2E_DB_URL, MOCK_ANTHROPIC_PORT, MOCK_ANTHROPIC_URL } from './e2e/paths';

const appDir = fileURLToPath(new URL('.', import.meta.url));

const PORT = 3100;

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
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
      env: { CERTIHELP_DB_URL: E2E_DB_URL, ANTHROPIC_BASE_URL: MOCK_ANTHROPIC_URL },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
