'use client';
import { createAuthClient } from 'better-auth/react';

/** Browser client. Talks to /api/auth on the current origin. */
export const authClient = createAuthClient();
