import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { E2E_DB } from './e2e/paths';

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
  webServer: {
    command: `node e2e/reset-db.mjs && npm run build && npx next start -p ${PORT}`,
    cwd: appDir,
    url: `http://localhost:${PORT}`,
    env: { CERTIHELP_DB: E2E_DB },
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
