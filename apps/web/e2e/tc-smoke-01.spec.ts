import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { E2E_ADMIN, E2E_BASE_URL, REPO_ROOT } from './paths';
import { paceSignIn } from './helpers';

/** Runs scripts/smoke-prod.mjs and returns its exit code and output. */
function runSmoke(env: Record<string, string>): Promise<{ code: number | null; output: string }> {
  const script = resolve(REPO_ROOT, 'scripts', 'smoke-prod.mjs');
  return new Promise((resolveRun, reject) => {
    const child = spawn(process.execPath, [script], { env: { ...process.env, ...env }, cwd: REPO_ROOT });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', reject);
    child.on('close', (code) => resolveRun({ code, output }));
  });
}

// The production smoke script (docs/DEPLOY.md) must pass against the E2E server, so the script itself stays correct.
test.describe('TC-SMOKE-01', () => {
  test('scripts/smoke-prod.mjs passes against the local E2E server as the E2E admin', async () => {
    test.setTimeout(420_000);
    // The script signs in and up through the UI; keep its first request clear of this worker's previous sign-ins.
    await paceSignIn();
    const run = await runSmoke({
      BASE_URL: E2E_BASE_URL,
      SMOKE_ADMIN_EMAIL: E2E_ADMIN.email,
      SMOKE_ADMIN_PASSWORD: E2E_ADMIN.password,
    });
    expect(run.code, run.output).toBe(0);
    expect(run.output).not.toContain('FAIL');
  });
});
