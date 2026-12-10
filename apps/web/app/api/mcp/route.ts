import { registerCertihelp, SERVER_INSTRUCTIONS, SERVER_VERSION } from '@certihelp/mcp';
import { createMcpHandler, withMcpAuth } from 'mcp-handler';
import { publicOrigin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { verifyMcpToken } from '@/lib/mcp-auth';

/**
 * Remote MCP endpoint (Streamable HTTP, stateless) for claude.ai / Claude Desktop custom connectors and ChatGPT.
 * Bearer token only: the cookie session is not used here (proxy.ts leaves /api/mcp to this route).
 * Each call works for the account in the token (`sub`), with the same tools and prompts as the stdio server.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const mcpHandler = createMcpHandler(
  async (server) => {
    registerCertihelp(server, await getDb(), (ctx) => {
      const userId = ctx.http?.authInfo?.extra?.userId;
      if (typeof userId !== 'string') throw new Error('인증된 사용자가 없습니다.');
      return userId;
    });
  },
  { serverInfo: { name: 'certihelp', version: SERVER_VERSION }, instructions: SERVER_INSTRUCTIONS },
);

const handler = withMcpAuth(mcpHandler, verifyMcpToken, {
  required: true,
  resourceUrl: publicOrigin(),
  resourceMetadataPath: '/.well-known/oauth-protected-resource',
});

export { handler as GET, handler as POST, handler as DELETE };
