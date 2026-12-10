import { expect, test } from '@playwright/test';
import { MCP_URL, pkcePair, registerPublicClient, runAuthorization, REDIRECT_URI, sharedAccessToken } from './remote-mcp';
import { randomBytes } from 'node:crypto';

function callToolRequest(token: string) {
  return {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
  };
}

// The remote endpoint accepts only tokens that this server issued for this endpoint (signature, audience, expiry).
test.describe('TC-REMOTE-04', () => {
  test('garbage and tampered tokens, and an ID token (audience = client), are refused with 401', async ({ browser, request }) => {
    const garbage = await request.post(MCP_URL, callToolRequest('not-a-real-token'));
    expect(garbage.status()).toBe(401);
    expect(garbage.headers()['www-authenticate']).toContain('resource_metadata=');

    // A valid token with its signature changed.
    const tokens = await sharedAccessToken(browser);
    const [header, payload, signature] = tokens.access_token.split('.');
    expect(signature, 'access token is a JWT').toBeTruthy();
    const flipped = signature.slice(0, -2) + (signature.slice(-2) === 'AA' ? 'BB' : 'AA');
    const tampered = await request.post(MCP_URL, callToolRequest(`${header}.${payload}.${flipped}`));
    expect(tampered.status()).toBe(401);

    // The ID token is signed by the same keys but its audience is the client, not the MCP endpoint.
    expect(tokens.id_token, 'openid scope gives an ID token').toBeTruthy();
    const idToken = await request.post(MCP_URL, callToolRequest(tokens.id_token!));
    expect(idToken.status()).toBe(401);

    // The valid access token still works (control).
    const ok = await request.post(MCP_URL, callToolRequest(tokens.access_token));
    expect(ok.status()).toBe(200);
  });

  test('refusing consent sends the client error=access_denied with the same state', async ({ browser, request }) => {
    const clientId = await registerPublicClient('E2E 거부 커넥터');
    const { challenge } = pkcePair();
    const state = randomBytes(12).toString('hex');
    const callback = await runAuthorization(browser, { clientId, clientName: 'E2E 거부 커넥터', challenge, state, decision: 'deny' });
    expect(callback.url.origin + callback.url.pathname).toBe(REDIRECT_URI);
    expect(callback.error).toBe('access_denied');
    expect(callback.code).toBeNull();
    expect(callback.state).toBe(state);
  });
});
