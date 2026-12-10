import { NextResponse } from 'next/server';
import { listUsersWithStats } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Every account with counts (no exam contents). Admins only. */
export async function GET() {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  return NextResponse.json({ users: await listUsersWithStats(await getDb()) });
}
