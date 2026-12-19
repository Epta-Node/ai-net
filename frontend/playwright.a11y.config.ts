import { defineConfig, devices } from '@playwright/test';

/**
 * Accessibility suite (#1024): Axe (WCAG 2.1 A/AA) over every app page in
 * both themes, headless Chromium. Kept apart from the functional e2e matrix
 * since the Axe engine's results do not depend on the browser.
 *
 *   npm run test:a11y
 */
export default defineConfig({
  testDir: './tests/accessibility',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report-a11y', open: 'never' }]],
  use: {
    baseURL: 'http://localhost:3000',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'a11y-chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 120 * 1000,
  },
});
