import { getSessionCookie } from 'better-auth/cookies';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * First gate for every app page and API route: checks that a session cookie is present.
 * It does not validate the session (that needs the database): pages and route handlers call requireUser() or
 * requireApiUser(), which do the real check.
 */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const path = `${pathname}${search}`;

  const headers = new Headers(req.headers);
  headers.set('x-certihelp-path', path);

  if (getSessionCookie(req)) return NextResponse.next({ request: { headers } });

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = '/sign-in';
  url.search = `?next=${encodeURIComponent(path)}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Everything except static assets, the auth pages and the auth API itself.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|sign-in|sign-up|api/auth/).*)'],
};
