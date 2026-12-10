import { NextResponse } from 'next/server';
import { changeUserRole } from '@/lib/admin';
import { apiError } from '@/lib/http';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Body: { "role": "user" | "admin" }. Admins only; an admin cannot change their own role. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const body = (await req.json().catch(() => null)) as { role?: unknown } | null;
  const role = body?.role;
  if (role !== 'user' && role !== 'admin') return apiError(400, '역할은 user 또는 admin이어야 합니다.');
  const result = await changeUserRole(admin.user.id, (await params).id, role);
  if (!result.ok) return apiError(result.status, result.error);
  return NextResponse.json({ role });
}
