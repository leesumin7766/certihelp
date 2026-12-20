import 'server-only';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { admin, jwt } from 'better-auth/plugins';
import { oauthProvider } from '@better-auth/oauth-provider';
import { createClient, type Client } from '@libsql/client';
import {
  claimOrphanExams,
  countAdmins,
  deleteUserData,
  getUserRole,
  isListedAdminEmail,
  listUsers,
  promoteIfListed,
  verifyEmailIfGoogleLinked,
} from '@certihelp/core';
import { getDb, getDbConfig } from './db';
import { googleOAuthConfig } from './google';
import { ACCOUNT_LINKING_OPTIONS, adminRoleForNewUser, socialProvidersFor } from './auth-options';
import { LibsqlDialect } from './libsql-dialect';

/**
 * The single Better Auth instance of the web app. It is also the OAuth 2.1 authorization server of the remote MCP
 * endpoint (`/api/mcp`): claude.ai and ChatGPT register as clients, the user signs in here and consents.
 * Tables live in the same libSQL database and are created by core migrations v3 and v5 (never by runtime auto-migrate).
 */

/**
 * Public origin of the web app, without a trailing slash. It is the issuer and the MCP resource base, so a deployment
 * must not fall back to localhost. Order: BETTER_AUTH_URL, then Vercel's production domain
 * (VERCEL_PROJECT_PRODUCTION_URL, set by Vercel at build and run time), then localhost outside Vercel.
 */
export function publicOrigin(): string {
  const configured = process.env.BETTER_AUTH_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  const vercelProduction = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProduction) return `https://${vercelProduction.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  if (process.env.VERCEL === '1') {
    throw new Error('BETTER_AUTH_URL is not set. Set it to the deployed address, for example https://certihelp.example.com.');
  }
  return 'http://localhost:3000';
}

/** The protected resource: the remote MCP endpoint. Access tokens carry it as `aud` (RFC 8707 `resource`). */
export function mcpResourceUrl(): string {
  return `${publicOrigin()}/api/mcp`;
}

/** The MCP endpoint's scopes. The OIDC scope `openid` belongs to the authorization server only. */
export const MCP_SCOPES = ['openid', 'profile', 'email', 'offline_access'] as const;

/**
 * Accounts whose email is in ADMIN_EMAILS (comma-separated, optional) become admins, but only with a VERIFIED email
 * (Google sign-ins verify it; email/password sign-ups do not). The rule runs when the account is created and again
 * when a session is created, so adding an address to the list and signing in with Google is enough. Admins are never
 * demoted automatically; other roles are changed on the /admin page.
 */
export function adminEmailsFromEnv(): string[] {
  return (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.length > 0);
}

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
    baseURL: publicOrigin(),
    secret: resolveSecret(),
    database: { dialect: new LibsqlDialect(openAuthClient), type: 'sqlite' },
    // Google (only with GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET). Callback: <origin>/api/auth/callback/google.
    socialProviders: socialProvidersFor(googleOAuthConfig()),
    // Implicit linking off, explicit linking from /settings only (lib/auth-options.ts explains the values).
    account: { accountLinking: ACCOUNT_LINKING_OPTIONS },
    // Client IP for rate limiting: Vercel sets x-vercel-forwarded-for itself (clients cannot spoof it);
    // x-forwarded-for is only the fallback for local runs and E2E.
    advanced: { ipAddress: { ipAddressHeaders: ['x-vercel-forwarded-for', 'x-forwarded-for'] } },
    // Self-service account deletion (/settings). Better Auth checks the password, then runs beforeDelete, then removes
    // the user row (sessions and accounts follow). The app data goes first, in beforeDelete, so nothing is left behind.
    user: {
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          const db = await getDb();
          // The last admin keeps the admin area reachable: refuse here, not only in the UI.
          if ((await getUserRole(db, user.id)) === 'admin' && (await countAdmins(db)) <= 1) {
            throw APIError.from('BAD_REQUEST', {
              code: 'LAST_ADMIN',
              message: '마지막 관리자 계정은 삭제할 수 없습니다. 다른 관리자를 지정한 뒤 다시 시도하세요.',
            });
          }
          await deleteUserData(db, user.id);
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      requireEmailVerification: false,
    },
    plugins: [
      jwt(),
      oauthProvider({
        loginPage: '/sign-in',
        consentPage: '/consent',
        scopes: [...MCP_SCOPES],
        // claude.ai and ChatGPT register themselves (RFC 7591) without a session. Public clients only: PKCE is
        // required for them, and no client secret is issued.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // Registrations that omit application_type: loopback http redirects (native clients) are allowed.
        clientRegistrationDefaultApplicationType: 'infer',
        grantTypes: ['authorization_code', 'refresh_token'],
        resources: [mcpResourceUrl()],
        clientRegistrationDefaultResources: [mcpResourceUrl()],
      }),
      // Roles ('user' by default, 'admin' for the admin page). Columns: migration v6 (packages/core/src/db.ts).
      admin({ defaultRole: 'user', adminRoles: ['admin'] }),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const adminEmails = adminEmailsFromEnv();
            const role = adminRoleForNewUser({ email: user.email, emailVerified: Boolean(user.emailVerified) }, adminEmails);
            if (role === 'admin') return { data: { ...user, role } };
            if (isListedAdminEmail(user.email, adminEmails)) {
              // Listed but unverified (email/password): stays a user. Google sign-ups arrive verified.
              console.warn(
                '[auth] ADMIN_EMAILS에 있는 주소지만 이메일이 인증되지 않아 사용자로 가입했습니다. Google로 로그인하면 관리자가 됩니다.',
              );
            }
            return;
          },
          after: async (user) => {
            // Exams created before accounts existed have no owner. A single-user install keeps its data by
            // giving them to the first account. Later sign-ups start empty.
            const db = await getDb();
            if ((await listUsers(db)).length === 1) await claimOrphanExams(db, user.id);
          },
        },
      },
      session: {
        create: {
          // Runs for every new session (sign-in, sign-up, Google callback). The rows of this sign-in are committed by then.
          after: async (session) => {
            const db = await getDb();
            // A linked Google account proves the email (linking needs Google's verified address): mark the account.
            await verifyEmailIfGoogleLinked(db, session.userId);
            const adminEmails = adminEmailsFromEnv();
            if (adminEmails.length === 0) return;
            const result = await promoteIfListed(db, session.userId, adminEmails);
            if (result === 'unverified') {
              console.warn('[auth] ADMIN_EMAILS에 있는 계정이 이메일 미인증 상태라 관리자가 되지 않았습니다.');
            }
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
const cache = globalThis as typeof globalThis & { __certihelpAuth?: Auth };

/**
 * The Better Auth instance, created on first use (at request time). Constructing it runs the oauth-provider plugin's
 * startup seed against the database, so it must never happen at import time: `next build` evaluates route modules,
 * and on Vercel that would connect to the production database. Cached on globalThis for dev hot reloads.
 */
export function getAuth(): Auth {
  return (cache.__certihelpAuth ??= createAuth());
}

// Env-only checks, so a Vercel build fails fast without touching the database. (No DB access happens at import.)
if (process.env.VERCEL === '1') {
  publicOrigin();
  if (!process.env.BETTER_AUTH_SECRET?.trim()) {
    throw new Error('BETTER_AUTH_SECRET is not set. Add it to the project environment variables before deploying.');
  }
}
