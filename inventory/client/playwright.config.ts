import { defineConfig, devices } from '@playwright/test';

/**
 * UI smoke (trd.md §5.9). `pnpm test:e2e` starts everything it needs: the API on a new in-memory
 * database (server/test/e2e-server.ts) and the built client, on ports `pnpm dev` doesn't use.
 * To run against a stack that is already up, set E2E_BASE_URL, and E2E_LOGIN / E2E_PASSWORD to a
 * seeded Admin whose password is already changed.
 */
const API_PORT = 4110;
const CLIENT_PORT = 5183;
const running = process.env.E2E_BASE_URL;

// The throwaway database's Admin. Workers and both servers inherit these.
process.env.E2E_LOGIN ??= '01700000001';
process.env.E2E_PASSWORD ??= 'E2e-admin-pass-1';

export default defineConfig({
  testDir: './e2e',
  // Logins and password changes hash with bcrypt (cost 12, trd.md §5.5), about 1 s each here; with
  // several workers logging in at once they queue, so 5 s is too short for a redirect after login.
  expect: { timeout: 15_000 },
  timeout: 60_000,
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: running ?? `http://localhost:${CLIENT_PORT}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } } }],
  webServer: running
    ? undefined
    : [
        {
          command: 'pnpm e2e:server',
          cwd: '../server',
          env: { PORT: String(API_PORT) },
          url: `http://localhost:${API_PORT}/api/health`,
          // The first run downloads mongod.
          timeout: 180_000,
        },
        {
          command: `pnpm exec vite build && pnpm exec vite preview --port ${CLIENT_PORT} --strictPort`,
          env: { VITE_API_TARGET: `http://localhost:${API_PORT}` },
          url: `http://localhost:${CLIENT_PORT}`,
          timeout: 120_000,
        },
      ],
});
