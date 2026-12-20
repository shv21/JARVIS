import { defineConfig, devices } from '@playwright/test';

/**
 * E2E runs against a dedicated test database (prisma/test.db) and with the
 * local model disabled (unreachable OLLAMA_BASE_URL) so the deterministic
 * fallback parser drives the scripted conversation fast and reliably.
 */
export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3100',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  globalSetup: './tests/global-setup.ts',
  webServer: {
    command: 'npx next dev -p 3100',
    url: 'http://localhost:3100',
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: 'file:./test.db',
      OLLAMA_BASE_URL: 'http://127.0.0.1:9',
    },
  },
});
