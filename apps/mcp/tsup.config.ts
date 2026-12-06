import { readFile, writeFile } from 'node:fs/promises';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: false,
  dts: false,
  // Bundle the workspace core package; keep npm dependencies external.
  noExternal: ['@certihelp/core'],
  external: ['@modelcontextprotocol/sdk', 'zod'],
  banner: { js: '#!/usr/bin/env node' },
  async onSuccess() {
    // tsup strips the `node:` prefix from builtins it does not know (node:sqlite is newer than its
    // builtin list), which makes the bundled import unresolvable. Restore the specifier.
    const file = 'dist/index.js';
    const src = await readFile(file, 'utf8');
    const fixed = src.replace(/from "sqlite";/g, 'from "node:sqlite";');
    if (!fixed.includes('from "node:sqlite"')) throw new Error('expected sqlite import in bundle');
    await writeFile(file, fixed);
  },
});
