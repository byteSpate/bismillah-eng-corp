import path from 'node:path';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/cli.ts', 'src/serverless.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // @shared/* is source outside this project: bundle it, and let its imports of zod/date-fns
  // resolve from this project's node_modules.
  noExternal: [/^@shared\//],
  esbuildOptions(options) {
    options.alias = { '@shared': path.resolve(import.meta.dirname, '../shared') };
    options.nodePaths = [path.resolve(import.meta.dirname, 'node_modules')];
  },
});
