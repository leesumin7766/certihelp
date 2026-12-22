import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { type Conn } from './db';

/**
 * Default-seed loader. A seed set is one JSON file in packages/core/seed/ (see README 기본 문제 세트):
 *   { "cert": "<certification slug>", "title": "...", "version": 1, "license": "...", "questions": [ ...question JSON ] }
 * The files are read at runtime (the folder is not part of the module graph), so the web app passes its own path.
 * Override the folder with CERTIHELP_SEED_DIR (the E2E run uses a fixture folder).
 */

const here = dirname(fileURLToPath(import.meta.url)); // <repo>/packages/core/src (in a bundle: wherever the bundle is)

export const SeedSetFile = z.object({
  cert: z.string().trim().min(1, 'cert: 자격증 슬러그가 없습니다'),
  title: z.string().trim().min(1, 'title: 제목이 없습니다'),
  version: z.number().int().min(1, 'version: 1 이상의 정수여야 합니다'),
  license: z.string().trim().min(1, 'license: 라이선스 표기가 없습니다'),
  questions: z.array(z.unknown()),
});

export interface SeedSet {
  cert: string;
  title: string;
  version: number;
  license: string;
  questions: unknown[];
  /** File name the set was read from (for messages). */
  file: string;
}

/** The seed folder: CERTIHELP_SEED_DIR, else <core package>/seed. */
export function defaultSeedDir(): string {
  const env = process.env.CERTIHELP_SEED_DIR?.trim();
  return env ? resolve(env) : resolve(here, '../seed');
}

/**
 * Every seed set in the folder, sorted by file name. A missing folder gives an empty list; a file that does not match
 * the format is skipped (its error is returned in `invalid`, so the admin page can show it).
 */
export function listSeedSets(opts: { dir?: string } = {}): { sets: SeedSet[]; invalid: { file: string; error: string }[] } {
  const dir = opts.dir ?? defaultSeedDir();
  const sets: SeedSet[] = [];
  const invalid: { file: string; error: string }[] = [];
  if (!existsSync(/* turbopackIgnore: true */ dir)) return { sets, invalid };
  const files = readdirSync(/* turbopackIgnore: true */ dir)
    .filter((f) => f.toLowerCase().endsWith('.json'))
    .sort();
  for (const file of files) {
    try {
      const raw = JSON.parse(readFileSync(join(/* turbopackIgnore: true */ dir, file), 'utf8')) as unknown;
      const parsed = SeedSetFile.safeParse(raw);
      if (!parsed.success) {
        invalid.push({ file, error: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ') });
        continue;
      }
      sets.push({ ...parsed.data, file });
    } catch (err) {
      invalid.push({ file, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { sets, invalid };
}

/** The seed_key of one question of a set: `${cert}:${version}:${index}` (index is the position in the file). */
export function seedKey(set: Pick<SeedSet, 'cert' | 'version'>, index: number): string {
  return `${set.cert}:${set.version}:${index}`;
}

/** How many questions of the set are already in the bank (imported as draft or published). */
export async function seedSetStatus(db: Conn, set: SeedSet): Promise<{ total: number; imported: number }> {
  const keys = set.questions.map((_, i) => seedKey(set, i));
  if (keys.length === 0) return { total: 0, imported: 0 };
  const r = await db.execute({
    sql: `SELECT COUNT(*) AS n FROM questions WHERE seed_key IN (${keys.map(() => '?').join(', ')})`,
    args: keys,
  });
  return { total: keys.length, imported: Number((r.rows[0] as unknown as { n: number }).n) };
}
