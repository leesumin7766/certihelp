import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { getAuth } from './auth';

/** Set by proxy.ts on every request: the path and query being served. Used to build ?next= for redirects. */
export const PATH_HEADER = 'x-certihelp-path';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

/** The signed-in user, or null. Checks the session on the server (the proxy only checks that a cookie exists). */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;
  const { id, name, email } = session.user;
  return { id, name, email };
}

/** For pages and server components: a signed-out visitor is sent to /sign-in?next=<this page>. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (user) return user;
  const path = (await headers()).get(PATH_HEADER) ?? '/';
  redirect(`/sign-in?next=${encodeURIComponent(path)}`);
}

export type ApiUserResult = { ok: true; user: SessionUser } | { ok: false; response: NextResponse };

/** For route handlers: a signed-out caller gets a 401 JSON response. Use as `const a = await requireApiUser(); if (!a.ok) return a.response;`. */
export async function requireApiUser(): Promise<ApiUserResult> {
  const user = await getCurrentUser();
  if (user) return { ok: true, user };
  return { ok: false, response: NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 }) };
}
