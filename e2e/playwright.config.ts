import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests drive a real browser against a running app.
 * Locally: start the API (:3000) and web dev server (:5173) first.
 * In CI: E2E_BASE_URL points at the app deployed in kind.
 */
export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    ignoreHTTPSErrors: true, // the local ingress uses a self-signed certificate
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Reach inventory.local without editing /etc/hosts, e.g. E2E_HOST_RULES="MAP inventory.local 127.0.0.1"
    launchOptions: process.env.E2E_HOST_RULES
      ? { args: [`--host-resolver-rules=${process.env.E2E_HOST_RULES}`] }
      : undefined,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
