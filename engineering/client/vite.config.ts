import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API_TARGET = process.env.VITE_API_TARGET ?? 'http://localhost:4200';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@ui': path.resolve(import.meta.dirname, 'src/ui'),
      '@shared': path.resolve(import.meta.dirname, '../shared'),
    },
    // Files in ../shared import zod/date-fns; resolve them from this project.
    dedupe: ['zod', 'date-fns', '@date-fns/tz'],
  },
  server: {
    port: 5174,
    proxy: { '/api': { target: API_TARGET, changeOrigin: false } },
  },
  // Not Vite's default "assets": Engineering has a page at /assets, and web servers would look in the folder.
  build: { sourcemap: true, assetsDir: 'static' },
});
