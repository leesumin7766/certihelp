import { toNextJsHandler } from 'better-auth/next-js';
import { getAuth } from '@/lib/auth';
import { preflight, withCors } from '@/lib/cors';
import { traceRoute } from '@/lib/db-trace';

export const dynamic = 'force-dynamic';

/** OAuth endpoints that browser-based MCP clients call directly (metadata, registration, token exchange, keys). */
function needsCors(req: Request): boolean {
  const { pathname } = new URL(req.url);
  return (
    pathname.startsWith('/api/auth/.well-known/') ||
    pathname === '/api/auth/jwks' ||
    pathname === '/api/auth/oauth2/token' ||
    pathname === '/api/auth/oauth2/register' ||
    pathname === '/api/auth/oauth2/revoke' ||
    pathname === '/api/auth/oauth2/userinfo'
  );
}

export const GET = traceRoute(async function GET(req: Request) {
  const res = await toNextJsHandler(getAuth()).GET(req);
  return needsCors(req) ? withCors(res) : res;
});

export async function POST(req: Request) {
  const res = await toNextJsHandler(getAuth()).POST(req);
  return needsCors(req) ? withCors(res) : res;
}

export async function OPTIONS(req: Request) {
  return needsCors(req) ? preflight(req) : new Response(null, { status: 404 });
}
