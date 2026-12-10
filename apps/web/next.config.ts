import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // @certihelp/core and @certihelp/mcp are consumed as TypeScript source (their package.json points at src/).
  transpilePackages: ['@certihelp/core', '@certihelp/mcp'],
  // libSQL ships native bindings; keep them out of the server bundle so they load from node_modules.
  serverExternalPackages: ['@libsql/client', 'libsql'],
  // Next.js would otherwise generate AGENTS.md files, which this repo does not want.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
