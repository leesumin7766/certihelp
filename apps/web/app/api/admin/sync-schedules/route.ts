import { NextResponse } from 'next/server';
import { runQnetSync } from '@/lib/qnet-sync';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Admin: runs the official schedule sync now (same code as the daily cron). */
export async function POST() {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const summary = await runQnetSync();
  return NextResponse.json(summary, { status: summary.ok ? 200 : 502 });
}
