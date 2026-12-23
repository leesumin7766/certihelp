import { NextResponse } from 'next/server';
import { listReports } from '@certihelp/core';
import { getDb } from '@/lib/db';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Admin: question reports. Open ones by default; ?open=0 lists the resolved ones. */
export async function GET(req: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const open = new URL(req.url).searchParams.get('open') !== '0';
  return NextResponse.json({ reports: await listReports(await getDb(), admin.user.id, { open }) });
}
