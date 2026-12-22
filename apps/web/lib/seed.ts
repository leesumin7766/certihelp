import 'server-only';
import { resolve } from 'node:path';
import { listSeedSets, type SeedSet } from '@certihelp/core';

/**
 * Default question sets (packages/core/seed/*.json), read at request time. The web app passes the folder itself:
 * inside the Next.js bundle the core package cannot find its own folder. CERTIHELP_SEED_DIR overrides it (E2E uses a
 * fixture folder). The folder is also listed in next.config.ts (outputFileTracingIncludes) so Vercel deploys it.
 */
export function seedFolder(): string {
  const env = process.env.CERTIHELP_SEED_DIR?.trim();
  return env ? resolve(env) : resolve(/* turbopackIgnore: true */ process.cwd(), '../../packages/core/seed');
}

export function loadSeedSets(): { sets: SeedSet[]; invalid: { file: string; error: string }[] } {
  return listSeedSets({ dir: seedFolder() });
}
