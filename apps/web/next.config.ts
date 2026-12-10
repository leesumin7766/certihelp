import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // @certihelp/core is consumed as TypeScript source (its package.json points at src/index.ts).
  transpilePackages: ['@certihelp/core'],
  // libSQL ships native bindings; keep them out of the server bundle so they load from node_modules.
  serverExternalPackages: ['@libsql/client', 'libsql'],
  // Next.js would otherwise generate AGENTS.md files, which this repo does not want.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
