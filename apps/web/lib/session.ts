import 'server-only';
import { cache } from 'react';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { getUserRole, type UserRole } from '@certihelp/core';
import { getAuth } from './auth';
import { getDb } from './db';

/** Set by proxy.ts on every request: the path and query being served. Used to build ?next= for redirects. */
export const PATH_HEADER = 'x-certihelp-path';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

/**
 * The signed-in user, or null. Checks the session on the server (the proxy only checks that a cookie exists).
 * Cached per request (React cache): the layout and the page of one render share one session lookup, which costs
 * several database reads. The session is not cached across requests (see the README 성능 메모 on cookieCache).
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;
  const { id, name, email } = session.user;
  // The role is read from the database on each admin check (requireAdmin); this value is for display only.
  const role: UserRole = (session.user as { role?: string | null }).role === 'admin' ? 'admin' : 'user';
  return { id, name, email, role };
});

/** For pages and server components: a signed-out visitor is sent to /sign-in?next=<this page>. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (user) return user;
  const path = (await headers()).get(PATH_HEADER) ?? '/';
  redirect(`/sign-in?next=${encodeURIComponent(path)}`);
}

/**
 * For admin pages: a signed-out visitor goes to /sign-in (requireUser), and a signed-in user who is not an admin gets
 * the 404 page, so the admin area does not reveal that it exists. The role is read from the database here, so a
 * demotion takes effect immediately, even for a session that was opened before it.
 */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if ((await getUserRole(await getDb(), user.id)) !== 'admin') notFound();
  return { ...user, role: 'admin' };
}

export type ApiUserResult = { ok: true; user: SessionUser } | { ok: false; response: NextResponse };

/** For route handlers: a signed-out caller gets a 401 JSON response. Use as `const a = await requireApiUser(); if (!a.ok) return a.response;`. */
export async function requireApiUser(): Promise<ApiUserResult> {
  const user = await getCurrentUser();
  if (user) return { ok: true, user };
  return { ok: false, response: NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 }) };
}

export type ApiAdminResult = { ok: true; user: SessionUser } | { ok: false; response: NextResponse };

/** For admin route handlers: 401 without a session, 403 JSON for a signed-in user who is not an admin. */
export async function requireApiAdmin(): Promise<ApiAdminResult> {
  const auth = await requireApiUser();
  if (!auth.ok) return auth;
  if ((await getUserRole(await getDb(), auth.user.id)) !== 'admin') {
    return { ok: false, response: NextResponse.json({ error: '관리자만 사용할 수 있습니다.' }, { status: 403 }) };
  }
  return { ok: true, user: { ...auth.user, role: 'admin' } };
}
