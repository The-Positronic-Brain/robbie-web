import { defineConfig } from '@playwright/test';

/**
 * Accounts, people and spaces, against stubbed responses.
 *
 * Unlike the smoke suite these need no Brain Server: what they check is what the interface
 * shows, keeps and sends. The production build is served and every `/v1` request is answered
 * inside the test.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: [
    'accounts.spec.ts',
    'notes.spec.ts',
    'corrected.spec.ts',
    'graph.spec.ts',
    'pairing.spec.ts',
    'voices.spec.ts',
  ],
  timeout: 30_000,
  expect: { timeout: 5_000 },
  workers: 2,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://127.0.0.1:5176', trace: 'retain-on-failure' },
  webServer: {
    command:
      'pnpm exec vite build && pnpm exec vite preview --host 127.0.0.1 --port 5176 --strictPort',
    url: 'http://127.0.0.1:5176',
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
