import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { E2E_BASE_URL, REPO_ROOT } from './paths';

// The post-deploy check (docs/DEPLOY.md) must pass against the E2E server, so the script itself stays correct.
test.describe('TC-DEPLOY-01', () => {
  test('scripts/check-deploy.mjs passes against the running server', () => {
    const script = resolve(REPO_ROOT, 'scripts', 'check-deploy.mjs');
    const run = spawnSync(process.execPath, [script, E2E_BASE_URL], { encoding: 'utf8', timeout: 120_000 });
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    expect(run.stdout).not.toContain('FAIL');
  });
});
