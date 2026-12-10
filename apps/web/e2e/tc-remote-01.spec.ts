import { expect, test } from '@playwright/test';
import { E2E_BASE_URL } from './paths';

// Discovery for remote MCP clients (claude.ai, ChatGPT, MCP Inspector): the endpoint challenges unauthenticated
// requests and the metadata documents describe the authorization server.
test.describe('TC-REMOTE-01', () => {
  test('unauthenticated MCP call gets 401 with resource metadata, and the metadata documents are served', async ({ request }) => {
    const unauth = await request.post('/api/mcp', { data: { jsonrpc: '2.0', id: 1, method: 'ping' } });
    expect(unauth.status()).toBe(401);
    const challenge = unauth.headers()['www-authenticate'];
    expect(challenge).toContain('Bearer');
    const match = /resource_metadata="([^"]+)"/.exec(challenge ?? '');
    expect(match, challenge).not.toBeNull();
    expect(match![1]).toBe(`${E2E_BASE_URL}/.well-known/oauth-protected-resource`);

    const resource = await request.get(match![1]);
    expect(resource.status()).toBe(200);
    expect(resource.headers()['access-control-allow-origin']).toBe('*');
    const protectedMeta = await resource.json();
    expect(protectedMeta.resource).toBe(`${E2E_BASE_URL}/api/mcp`);
    expect(protectedMeta.authorization_servers).toEqual([`${E2E_BASE_URL}/api/auth`]);
    expect(protectedMeta.bearer_methods_supported).toEqual(['header']);

    // Path-inserted variant of the protected resource document (RFC 9728 for the resource /api/mcp).
    const resourceInserted = await request.get('/.well-known/oauth-protected-resource/api/mcp');
    expect(resourceInserted.status()).toBe(200);
    expect((await resourceInserted.json()).resource).toBe(`${E2E_BASE_URL}/api/mcp`);

    const authServer = await request.get('/.well-known/oauth-authorization-server');
    expect(authServer.status()).toBe(200);
    const meta = await authServer.json();
    expect(meta.issuer).toBe(`${E2E_BASE_URL}/api/auth`);
    expect(meta.authorization_endpoint).toBe(`${E2E_BASE_URL}/api/auth/oauth2/authorize`);
    expect(meta.token_endpoint).toBe(`${E2E_BASE_URL}/api/auth/oauth2/token`);
    expect(meta.registration_endpoint).toBe(`${E2E_BASE_URL}/api/auth/oauth2/register`);
    expect(meta.code_challenge_methods_supported).toContain('S256');

    // Path-inserted variant (RFC 8414 for an issuer with a path) answers as well.
    const inserted = await request.get('/.well-known/oauth-authorization-server/api/auth');
    expect(inserted.status()).toBe(200);
    expect((await inserted.json()).issuer).toBe(`${E2E_BASE_URL}/api/auth`);

    const oidc = await request.get('/.well-known/openid-configuration');
    expect(oidc.status()).toBe(200);
    expect((await oidc.json()).issuer).toBe(`${E2E_BASE_URL}/api/auth`);
  });
});
