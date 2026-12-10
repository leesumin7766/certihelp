import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { openDb, resolveDbUrl } from '@certihelp/core';
import { createServer } from './server';
import { resolveUser, UserResolutionError } from './user';

// stdout is the MCP protocol channel: never write to it. Logs go to stderr.
async function main(): Promise<void> {
  const db = await openDb();
  let user;
  try {
    user = await resolveUser(db);
  } catch (err) {
    db.close();
    if (err instanceof UserResolutionError) {
      console.error(`[certihelp-mcp] ${err.message}`);
      process.exit(1);
    }
    throw err;
  }

  const server = createServer(db, { userId: user.id });
  const transport = new StdioServerTransport();

  const shutdown = () => {
    try {
      db.close();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await server.connect(transport);
  console.error(`[certihelp-mcp] ready (db=${resolveDbUrl()}, user=${user.email})`);
}

main().catch((err) => {
  console.error('[certihelp-mcp] fatal:', err);
  process.exit(1);
});
