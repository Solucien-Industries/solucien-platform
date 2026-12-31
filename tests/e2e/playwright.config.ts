import { defineConfig, devices } from '@playwright/test';

/** Starts the real API (seeded, sandbox mode) plus both front-ends. */
export default defineConfig({
  testDir: '.', timeout: 60_000, retries: process.env.CI ? 1 : 0, fullyParallel: false, workers: 1,
  reporter: [['list'], ['html', { outputFolder: '../../playwright-report', open: 'never' }]],
  use: { baseURL: 'http://localhost:5173', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    { command: 'npm run dev -w @solucien/api', url: 'http://localhost:4000/health', reuseExistingServer: !process.env.CI, timeout: 60_000,
      env: { NODE_ENV: 'development', DATABASE_PATH: ':memory:', SEED_DEMO_DATA: 'true', AUTH_MOCK_PROVIDER: 'true', SANDBOX_STAGE_DELAY_MS: '200', RATE_LIMIT_MAX: '100000', LOG_LEVEL: 'warn' } },
    { command: 'npm run dev -w @solucien/web', url: 'http://localhost:5173', reuseExistingServer: !process.env.CI },
    { command: 'npm run dev -w @solucien/admin', url: 'http://localhost:5174', reuseExistingServer: !process.env.CI },
  ],
});
