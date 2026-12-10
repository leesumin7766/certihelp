import 'server-only';
import { OAuthError, OAuthErrorCode, type AuthInfo } from '@modelcontextprotocol/server';
import { oauthProviderResourceClient } from '@better-auth/oauth-provider/resource-client';
import { auth, mcpResourceUrl } from './auth';

/**
 * Resource-server side of the remote MCP endpoint: the bearer token is an access token issued by this app's own
 * OAuth server (lib/auth.ts). The plugin checks it locally against the JWKS of the jwt plugin: signature, issuer,
 * audience (= this MCP endpoint) and expiry. Nothing is looked up in the database.
 */
const resourceClient = oauthProviderResourceClient(auth);

/** Returns the caller's identity for withMcpAuth. A token that fails any check is rejected with invalid_token. */
export async function verifyMcpToken(_req: Request, bearerToken?: string): Promise<AuthInfo | undefined> {
  if (!bearerToken) return undefined;
  let payload;
  try {
    payload = await resourceClient.getActions().verifyBearerToken(bearerToken, {
      verifyOptions: { audience: mcpResourceUrl() },
    });
  } catch {
    throw new OAuthError(OAuthErrorCode.InvalidToken, 'Invalid or expired access token');
  }
  const userId = typeof payload.sub === 'string' ? payload.sub : undefined;
  if (!userId) throw new OAuthError(OAuthErrorCode.InvalidToken, 'Access token has no subject');
  const scopes = typeof payload.scope === 'string' ? payload.scope.split(' ').filter(Boolean) : [];
  const clientId = typeof payload.azp === 'string' ? payload.azp : typeof payload.client_id === 'string' ? payload.client_id : '';
  return {
    token: bearerToken,
    clientId,
    scopes,
    expiresAt: typeof payload.exp === 'number' ? payload.exp : undefined,
    // The MCP tools read the account from here (registerCertihelp's getUserId).
    extra: { userId },
  };
}
