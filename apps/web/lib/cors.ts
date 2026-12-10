/**
 * CORS for the OAuth and discovery endpoints that browser-based MCP clients call (for example MCP Inspector).
 * These endpoints are public: metadata, dynamic client registration and token exchange. None of them uses
 * cookies, so `*` is safe. The MCP endpoint itself is called server-to-server and needs no CORS.
 */
export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '600',
};

/** Preflight answer (OPTIONS). Echoes the requested headers so that any client header is allowed. */
export function preflight(req?: Request): Response {
  const requested = req?.headers.get('access-control-request-headers');
  return new Response(null, {
    status: 204,
    headers: { ...CORS_HEADERS, 'Access-Control-Allow-Headers': requested || 'Authorization, Content-Type, Accept' },
  });
}

/** A copy of res with the CORS headers added. */
export function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [name, value] of Object.entries(CORS_HEADERS)) headers.set(name, value);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
