import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // App components use the automatic JSX runtime (Next.js), which the tests need too.
  esbuild: { jsx: 'automatic' },
  resolve: {
    // Same `@/` alias as tsconfig.json, so components imported by tests resolve the way Next.js resolves them.
    alias: { '@': fileURLToPath(new URL('./', import.meta.url)) },
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20000,
  },
});
