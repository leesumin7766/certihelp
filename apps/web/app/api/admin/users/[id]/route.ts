import { NextResponse } from 'next/server';
import { deleteUserAccount } from '@/lib/admin';
import { apiError } from '@/lib/http';
import { requireApiAdmin } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Deletes an account and all of its data. Admins only; an admin cannot delete themselves or the last admin. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const result = await deleteUserAccount(admin.user.id, (await params).id);
  if (!result.ok) return apiError(result.status, result.error);
  return NextResponse.json({ deleted: true });
}
