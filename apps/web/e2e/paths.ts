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
/** Mock Anthropic API (e2e/mock-anthropic.mjs). The web server points ANTHROPIC_BASE_URL here. */
export const MOCK_ANTHROPIC_PORT = 3199;
export const MOCK_ANTHROPIC_URL = `http://localhost:${MOCK_ANTHROPIC_PORT}`;
