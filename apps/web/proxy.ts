import { getSessionCookie } from 'better-auth/cookies';
import { NextResponse, type NextRequest } from 'next/server';
import { canonicalDecision, publicOriginFrom } from '@/lib/origin';

/**
 * Paths the cookie gate skips: the auth pages and API, the public discovery documents, the MCP endpoint and the public
 * pages (dashboard, schedules, certification pages, guide, calendar downloads). The public pages still show personal sections when a session
 * exists: they call getCurrentUser(), not requireUser().
 */
function isOpenPath(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname === '/schedules' ||
    pathname.startsWith('/certs/') ||
    pathname === '/guide' ||
    // Calendar downloads: the session file is public like the schedule; the personal feed checks its own token.
    pathname.startsWith('/api/calendar/session/') ||
    pathname === '/api/calendar/me.ics' ||
    pathname === '/sign-in' ||
    pathname === '/sign-up' ||
    pathname.startsWith('/api/auth/') ||
    pathname.startsWith('/api/cron/') || // Vercel Cron: the route checks its own bearer secret (CRON_SECRET)
    pathname === '/api/mcp' ||
    pathname.startsWith('/api/mcp/') ||
    pathname.startsWith('/.well-known/')
  );
}

/**
 * Runs first for every request. In production, a request on a host other than the canonical one (Vercel's per-deployment
 * and branch URLs) is sent to the canonical origin: GET and HEAD with a 308, anything else with a 421 that names the
 * canonical address (Better Auth rejects a POST whose Origin is not trusted, so a redirect would not help).
 * Preview and local runs are not affected.
 */
function canonicalHostResponse(req: NextRequest): NextResponse | null {
  const decision = canonicalDecision({
    vercelEnv: process.env.VERCEL_ENV,
    canonicalOrigin: publicOriginFrom(process.env),
    host: req.headers.get('host') ?? req.nextUrl.host,
    method: req.method,
    path: `${req.nextUrl.pathname}${req.nextUrl.search}`,
  });
  if (decision.kind === 'pass') return null;
  if (decision.kind === 'redirect') return NextResponse.redirect(decision.location, 308);
  return NextResponse.json(
    {
      error: `이 주소에서는 요청을 처리할 수 없습니다. ${publicOriginFrom(process.env)} 에서 다시 시도하세요.`,
      code: 'WRONG_HOST',
    },
    { status: 421 },
  );
}

/**
 * First gate for every app page and API route: checks that a session cookie is present.
 * Not applied to the auth pages and API, the OAuth discovery documents (/.well-known/*) or the MCP endpoint (/api/mcp).
 * It does not validate the session (that needs the database): pages and route handlers call requireUser() or
 * requireApiUser(), which do the real check.
 */
export function proxy(req: NextRequest) {
  const canonical = canonicalHostResponse(req);
  if (canonical) return canonical;

  const { pathname, search } = req.nextUrl;
  if (isOpenPath(pathname)) return NextResponse.next();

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
  // Everything except static assets. The canonical-host check applies to all of it; the cookie gate skips the open
  // paths listed in isOpenPath. The MCP endpoint takes only bearer tokens and checks them itself (app/api/mcp/route.ts).
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
