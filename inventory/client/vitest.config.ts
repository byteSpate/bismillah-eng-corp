import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@ui': path.resolve(import.meta.dirname, 'src/ui'),
      '@shared': path.resolve(import.meta.dirname, '../shared'),
    },
    dedupe: ['zod', 'date-fns', '@date-fns/tz'],
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
