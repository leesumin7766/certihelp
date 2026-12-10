import 'server-only';
import { headers } from 'next/headers';
import { APIError } from 'better-auth/api';
import { countAdmins, deleteUserData, getUserRole, type UserRole } from '@certihelp/core';
import { getAuth } from './auth';
import { getDb } from './db';

/**
 * Admin actions shared by the admin route handlers. The rules live here, not in the UI:
 * - an admin cannot change their own role or delete their own account;
 * - the last admin cannot be demoted or deleted (defense in depth: the caller is itself an admin, so the self rule
 *   already keeps one admin in place);
 * - the Better Auth calls carry the caller's request headers, so Better Auth also checks that the caller is an admin.
 */

export type AdminActionResult = { ok: true } | { ok: false; status: 400 | 404; error: string };

function fail(status: 400 | 404, error: string): AdminActionResult {
  return { ok: false, status, error };
}

/** Turns a Better Auth error into a result (404 stays 404, anything else is a 400); rethrows other errors. */
function fromApiError(err: unknown): AdminActionResult {
  if (err instanceof APIError) {
    return fail(err.statusCode === 404 ? 404 : 400, err.message || '요청을 처리하지 못했습니다.');
  }
  throw err;
}

export async function changeUserRole(actorId: string, targetId: string, role: UserRole): Promise<AdminActionResult> {
  if (role !== 'user' && role !== 'admin') return fail(400, '역할은 user 또는 admin이어야 합니다.');
  if (targetId === actorId) return fail(400, '자신의 권한은 변경할 수 없습니다.');

  const db = await getDb();
  const current = await getUserRole(db, targetId);
  if (!current) return fail(404, '사용자를 찾을 수 없습니다.');
  if (current === role) return { ok: true };
  if (current === 'admin' && (await countAdmins(db)) <= 1) {
    return fail(400, '마지막 관리자의 권한은 해제할 수 없습니다.');
  }

  try {
    await getAuth().api.setRole({ body: { userId: targetId, role }, headers: await headers() });
  } catch (err) {
    return fromApiError(err);
  }
  return { ok: true };
}

/**
 * Deletes the account and everything it owns. The app data goes first (deleteUserData, by user id), then the Better
 * Auth user with its sessions and accounts (removeUser). If the second step fails, the account remains with no data,
 * and the admin can retry.
 */
export async function deleteUserAccount(actorId: string, targetId: string): Promise<AdminActionResult> {
  if (targetId === actorId) return fail(400, '자신의 계정은 삭제할 수 없습니다.');

  const db = await getDb();
  const current = await getUserRole(db, targetId);
  if (!current) return fail(404, '사용자를 찾을 수 없습니다.');
  if (current === 'admin' && (await countAdmins(db)) <= 1) {
    return fail(400, '마지막 관리자 계정은 삭제할 수 없습니다.');
  }

  await deleteUserData(db, targetId);
  try {
    await getAuth().api.removeUser({ body: { userId: targetId }, headers: await headers() });
  } catch (err) {
    return fromApiError(err);
  }
  return { ok: true };
}
