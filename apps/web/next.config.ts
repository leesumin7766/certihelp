import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // @certihelp/core and @certihelp/mcp are consumed as TypeScript source (their package.json points at src/).
  transpilePackages: ['@certihelp/core', '@certihelp/mcp'],
  // libSQL ships native bindings; keep them out of the server bundle so they load from node_modules.
  serverExternalPackages: ['@libsql/client', 'libsql'],
  // Next.js would otherwise generate AGENTS.md files, which this repo does not want.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // The default question sets are read at request time from packages/core/seed (lib/seed.ts), so they are not part of
  // the module graph. Ask the file tracer to deploy them with the server functions (Vercel).
  outputFileTracingIncludes: { '/**': ['../../packages/core/seed/*.json'] },
};

export default nextConfig;
