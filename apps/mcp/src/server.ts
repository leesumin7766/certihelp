import { McpServer } from '@modelcontextprotocol/server';
import type { Db } from '@certihelp/core';
import { registerCertihelp, SERVER_INSTRUCTIONS, SERVER_VERSION } from './register';

export interface ServerOptions {
  /** Owner of every exam this server can read or write (a Better Auth user id). */
  userId: string;
}

/** stdio / test server: every call works for one fixed account. The web route uses registerCertihelp directly. */
export function createServer(db: Db, { userId }: ServerOptions): McpServer {
  const server = new McpServer({ name: 'certihelp', version: SERVER_VERSION }, { instructions: SERVER_INSTRUCTIONS });
  registerCertihelp(server, db, () => userId);
  return server;
}
