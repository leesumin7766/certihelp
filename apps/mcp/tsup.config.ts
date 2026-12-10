import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node20',
  outDir: 'dist',
  clean: true,
  sourcemap: false,
  dts: false,
  // Bundle the workspace core package; keep npm dependencies external.
  // @libsql/client ships native bindings, so it must be loaded from node_modules at runtime.
  noExternal: ['@certihelp/core'],
  external: ['@modelcontextprotocol/sdk', 'zod', '@libsql/client'],
  banner: { js: '#!/usr/bin/env node' },
});
