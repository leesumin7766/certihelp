import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { openDb } from '@certihelp/core';
import { createServer } from './server';

// stdout is the MCP protocol channel: never write to it. Logs go to stderr.
async function main(): Promise<void> {
  const db = openDb();
  const server = createServer(db);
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
  console.error(`[certihelp-mcp] ready (CERTIHELP_DB=${process.env.CERTIHELP_DB ?? '<default>'})`);
}

main().catch((err) => {
  console.error('[certihelp-mcp] fatal:', err);
  process.exit(1);
});
