import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests run real browsers against the production build (server + web). Phones use the
 * simulated motion source (`?sim=1`), which feeds synthetic sensor data through the real motion engine.
 * Set CHROME_PATH to use an installed Chrome; otherwise run `npx playwright install chromium` first.
 */
const PORT = Number(process.env.E2E_PORT ?? 3210);

export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      executablePath: process.env.CHROME_PATH || undefined,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
    },
  },
  webServer: {
    command: `node apps/server/dist/index.js`,
    url: `http://localhost:${PORT}/healthz`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: { PORT: String(PORT), LOG_LEVEL: 'warn', ROOM_IDLE_MINUTES: '5' },
  },
});
