'use client';
import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { createAuthClient } from 'better-auth/react';

/**
 * Browser client. Talks to /api/auth on the current origin.
 * oauthProviderClient() adds the signed OAuth query of the current page (set when the authorize endpoint sent the
 * user to /sign-in or /consent) to sign-in, sign-up and consent requests, so the OAuth flow continues after them.
 */
export const authClient = createAuthClient({ plugins: [oauthProviderClient()] });
