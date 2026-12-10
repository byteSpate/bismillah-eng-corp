import { defineConfig, devices } from '@playwright/test';

/**
 * UI smoke (trd.md §7). Needs the API on :4100 (seeded) and the client on :5173:
 *   server: pnpm dev    client: pnpm dev    then: pnpm test:e2e
 * E2E_LOGIN / E2E_PASSWORD are a seeded Admin whose password is already changed.
 */
export default defineConfig({
  testDir: './e2e',
  // Logins and password changes hash with bcrypt (cost 12, trd.md §5.5), about 1 s each here; with
  // several workers logging in at once they queue, so 5 s is too short for a redirect after login.
  expect: { timeout: 15_000 },
  timeout: 60_000,
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } } }],
});
