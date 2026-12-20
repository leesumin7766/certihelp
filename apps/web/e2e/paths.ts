import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url)); // apps/web/e2e

/** Throwaway SQLite file shared by the web server, the MCP server and the tests. Recreated on every run. */
export const E2E_DB = resolve(here, '..', '.e2e', 'certihelp-e2e.db');
/** libSQL URL for the same file (CERTIHELP_DB_URL for the web server, MCP server and tests). */
export const E2E_DB_URL = `file:${E2E_DB.replace(/\\/g, '/')}`;
/** Built MCP stdio entry point (TC-WEB-08 spawns it against E2E_DB). */
export const MCP_ENTRY = join(here, '..', '..', 'mcp', 'dist', 'index.js');
export const REPO_ROOT = resolve(here, '..', '..', '..');
/** Web server used by the E2E run (playwright.config.ts). Better Auth's BETTER_AUTH_URL must match it. */
export const E2E_BASE_URL = 'http://localhost:3100';
/** Account created by global-setup. Every spec runs as this user; TC-WEB-08 passes its email to the MCP server. */
export const E2E_USER = {
  name: 'E2E 사용자',
  email: 'e2e-user@certihelp.test',
  password: 'e2e-password-123',
};
/** Cookies of E2E_USER, saved by global-setup and loaded by every test context. */
export const E2E_STORAGE_STATE = resolve(here, '..', '.e2e', 'auth-state.json');
/**
 * Admin account created by global-setup. The web server gets its email in ADMIN_EMAILS (playwright.config.ts). Sign-up
 * alone does not make it an admin (the email is unverified); global-setup verifies the email and signs in again, which
 * is the session-time rule. Its cookies are saved separately and loaded only by the admin specs.
 */
export const E2E_ADMIN = {
  name: 'E2E 관리자',
  email: 'e2e-admin@certihelp.test',
  password: 'e2e-admin-123',
};
export const E2E_ADMIN_STORAGE_STATE = resolve(here, '..', '.e2e', 'admin-state.json');
/**
 * An account whose email IS in ADMIN_EMAILS but which signs up with email/password, so it is unverified. TC-ADMIN-04
 * checks it stays a user; TC-ADMIN-05 verifies the email (as a Google sign-in would) and checks the next sign-in makes it
 * an admin. Not created by global-setup.
 */
export const E2E_LISTED_UNVERIFIED = {
  name: 'E2E 목록 계정',
  email: 'e2e-listed@certihelp.test',
  password: 'e2e-listed-123',
};
/**
 * A listed account that signs up with a password and then links Google. The link itself cannot be run here (Google
 * is not reached), so TC-ADMIN-06 writes the account row a completed link leaves behind, then signs in for real.
 */
export const E2E_LISTED_LINKED = {
  name: 'E2E 연결 계정',
  email: 'e2e-linked@certihelp.test',
  password: 'e2e-linked-123',
};
/** Dummy Google OAuth client. Google itself is never reached: specs intercept accounts.google.com. */
export const E2E_GOOGLE_CLIENT_ID = 'e2e-google-client-id.apps.googleusercontent.com';
export const E2E_GOOGLE_CLIENT_SECRET = 'e2e-google-client-secret';
/** Mock Anthropic API (e2e/mock-anthropic.mjs). The web server points ANTHROPIC_BASE_URL here. */
export const MOCK_ANTHROPIC_PORT = 3199;
export const MOCK_ANTHROPIC_URL = `http://localhost:${MOCK_ANTHROPIC_PORT}`;
