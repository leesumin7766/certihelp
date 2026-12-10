import 'server-only';
import { oauthProviderAuthServerMetadata, oauthProviderOpenIdConfigMetadata } from '@better-auth/oauth-provider';
import { oauthProviderResourceClient } from '@better-auth/oauth-provider/resource-client';
import { getAuth, mcpResourceUrl } from './auth';
import { CORS_HEADERS } from './cors';

/**
 * Discovery documents for remote MCP clients (RFC 8414, RFC 9728, OIDC Discovery). The OAuth plugin builds them;
 * the route files under app/.well-known/ serve them at the root paths that clients probe.
 */

/** RFC 8414 authorization server metadata (issuer = Better Auth base URL, e.g. http://host/api/auth). */
export function authServerMetadata(req: Request): Promise<Response> {
  return oauthProviderAuthServerMetadata(getAuth(), { headers: CORS_HEADERS })(req);
}

/** OpenID Connect discovery document for the same issuer. */
export function openIdConfigMetadata(req: Request): Promise<Response> {
  return oauthProviderOpenIdConfigMetadata(getAuth(), { headers: CORS_HEADERS })(req);
}

/**
 * RFC 9728 protected resource metadata of the MCP endpoint: its resource identifier and the authorization server
 * that issues tokens for it. `scopes_supported` omits `openid`, which only the authorization server uses.
 */
export async function protectedResourceMetadata(): Promise<Response> {
  const body = await oauthProviderResourceClient(getAuth()).getActions().getProtectedResourceMetadata({
    resource: mcpResourceUrl(),
    scopes_supported: ['profile', 'email', 'offline_access'],
    bearer_methods_supported: ['header'],
  });
  return Response.json(body, {
    headers: { ...CORS_HEADERS, 'Cache-Control': 'public, max-age=300' },
  });
}
