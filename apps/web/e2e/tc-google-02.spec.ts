import { expect, test } from '@playwright/test';
import { paceSignIn, uniq } from './helpers';
import { authorizeUrl, pkcePair, registerPublicClient } from './remote-mcp';
import { captureGoogleNavigation, expectGoogleAuthorizeUrl, oauthStateValue } from './google';

// Signed out, in the middle of the remote-MCP (OAuth) flow: Google sign-in must carry that flow along.
test.use({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-forwarded-for': '10.0.6.2' } });

test.describe('TC-GOOGLE-02 Google sign-in inside the remote MCP authorize flow', () => {
  test('the sign-in page keeps the signed OAuth query; Google sign-in sends it to the server and stores it under the Google state', async ({
    page,
  }) => {
    const clientId = await registerPublicClient(uniq('구글 커넥터'));
    const { challenge } = pkcePair();
    const mcpState = `st-${Date.now().toString(36)}`;
    await page.goto(authorizeUrl(clientId, challenge, mcpState));
    await expect(page).toHaveURL(/\/sign-in\?/);
    await expect(page.getByRole('button', { name: 'Google로 계속하기', exact: true })).toBeVisible();

    await paceSignIn();
    // The browser's sign-in request must carry the signed OAuth query (added by oauthProviderClient).
    const socialRequest = page.waitForRequest(
      (req) => req.method() === 'POST' && req.url().endsWith('/api/auth/sign-in/social'),
    );
    const googleUrl = await captureGoogleNavigation(page, () =>
      page.getByRole('button', { name: 'Google로 계속하기', exact: true }).click(),
    );
    const body = (await socialRequest).postDataJSON() as { provider?: string; oauth_query?: string };
    expect(body.provider).toBe('google');
    expect(body.oauth_query, 'signed oauth_query sent with the Google sign-in request').toBeTruthy();
    const signed = new URLSearchParams(body.oauth_query!);
    expect(signed.get('client_id')).toBe(clientId);
    expect(signed.get('sig')).toBeTruthy();

    // Google receives its own state. The server stored the OAuth request under that state, so the Google callback
    // (/api/auth/callback/google) can resume the authorize flow: it reads this row and continues to consent or to
    // the client's redirect_uri. The callback itself needs Google's token exchange, so it is not run here.
    expectGoogleAuthorizeUrl(googleUrl);
    const stored = await oauthStateValue(googleUrl.searchParams.get('state')!);
    expect(stored, 'OAuth request stored under the Google state').not.toBeNull();
    expect(stored).toContain(clientId);
    expect(stored).toContain(mcpState);
  });
});
