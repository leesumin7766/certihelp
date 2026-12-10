import 'server-only';
import { betterAuth } from 'better-auth';
import { createClient, type Client } from '@libsql/client';
import { claimOrphanExams, listUsers } from '@certihelp/core';
import { getDb, getDbConfig } from './db';
import { LibsqlDialect } from './libsql-dialect';

/**
 * The single Better Auth instance of the web app. Phase 5c (remote MCP OAuth) adds the oauth-provider plugin here.
 * Tables live in the same libSQL database and are created by core migration v3 (never by runtime auto-migrate).
 */

// Used only in development and test. Production (NODE_ENV=production on Vercel) must set BETTER_AUTH_SECRET.
const DEV_SECRET = 'certihelp-development-secret-not-for-production-use';

function resolveSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production' && process.env.VERCEL === '1') {
    throw new Error('BETTER_AUTH_SECRET is not set. Add it to the project environment variables before deploying.');
  }
  console.warn('[auth] BETTER_AUTH_SECRET is not set; using an insecure development secret.');
  return DEV_SECRET;
}

/**
 * A client of its own, on the same database as core. Transactions of Better Auth therefore never share a
 * connection with core's withTx. Core's getDb() runs first so that migrations (and the auth tables) exist.
 */
async function openAuthClient(): Promise<Client> {
  await getDb();
  const { url, authToken } = getDbConfig();
  // Local files: `timeout` is applied to every native connection the client opens (a PRAGMA reaches only one).
  const local = url.startsWith('file:');
  const client = createClient({ url, authToken, intMode: 'number', ...(local ? { timeout: 5000 } : {}) });
  await client.execute('PRAGMA foreign_keys = ON');
  return client;
}

function createAuth() {
  return betterAuth({
    baseURL: process.env.BETTER_AUTH_URL?.trim() || 'http://localhost:3000',
    secret: resolveSecret(),
    database: { dialect: new LibsqlDialect(openAuthClient), type: 'sqlite' },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      requireEmailVerification: false,
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            // Exams created before accounts existed have no owner. A single-user install keeps its data by
            // giving them to the first account. Later sign-ups start empty.
            const db = await getDb();
            if ((await listUsers(db)).length === 1) await claimOrphanExams(db, user.id);
          },
        },
      },
    },
  });
}

type Auth = ReturnType<typeof createAuth>;
const cache = globalThis as typeof globalThis & { __certihelpAuth?: Auth };

/** Cached on globalThis so dev hot reloads do not open a new client each time. */
export const auth: Auth = (cache.__certihelpAuth ??= createAuth());
