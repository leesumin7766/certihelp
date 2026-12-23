import { NextResponse } from 'next/server';
import { z } from 'zod';
import { importSeedSet, seedSetStatus } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { apiError, readBody, validate } from '@/lib/http';
import { loadSeedSets } from '@/lib/seed';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

const ImportBody = z.object({
  seedCert: z.string().trim().min(1, '자격증 슬러그가 필요합니다.'),
  version: z.number({ error: '세트 버전이 필요합니다.' }).int().min(1),
});

/** Admin: imports one default question set as drafts (idempotent: questions already imported are skipped). */
export async function POST(req: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const body = await readBody(req);
  if (!body.ok) return apiError(400, 'JSON 본문이 올바르지 않습니다.');
  const parsed = validate(ImportBody, body.value);
  if (!parsed.ok) return apiError(400, parsed.message);
  const set = loadSeedSets().sets.find((s) => s.cert === parsed.data.seedCert && s.version === parsed.data.version);
  if (!set) return apiError(404, '가져올 기본 문제 세트를 찾을 수 없습니다.');
  try {
    const db = await getDb();
    const result = await importSeedSet(db, admin.user.id, set);
    return NextResponse.json({ ...result, title: set.title, status: await seedSetStatus(db, set) });
  } catch (err) {
    return apiError(400, err instanceof Error ? err.message : '문제 세트를 가져오지 못했습니다.');
  }
}
