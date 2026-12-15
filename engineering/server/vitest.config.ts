import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@shared': path.resolve(import.meta.dirname, '../shared') },
    // Files in ../shared import zod/date-fns; resolve them from this project.
    dedupe: ['zod', 'date-fns', '@date-fns/tz'],
  },
  test: {
    root: import.meta.dirname,
    dir: '..',
    include: ['server/src/**/*.test.ts', 'server/test/**/*.test.ts', 'shared/**/*.test.ts'],
    exclude: ['**/node_modules/**'],
    globalSetup: ['./test/global-setup.ts'],
    setupFiles: ['./test/setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
