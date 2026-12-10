import { toNextJsHandler } from 'better-auth/next-js';
import { auth } from '@/lib/auth';
import { preflight, withCors } from '@/lib/cors';

export const dynamic = 'force-dynamic';

const handlers = toNextJsHandler(auth);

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

export async function GET(req: Request) {
  const res = await handlers.GET(req);
  return needsCors(req) ? withCors(res) : res;
}

export async function POST(req: Request) {
  const res = await handlers.POST(req);
  return needsCors(req) ? withCors(res) : res;
}

export async function OPTIONS(req: Request) {
  return needsCors(req) ? preflight(req) : new Response(null, { status: 404 });
}
