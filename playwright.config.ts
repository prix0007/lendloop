/**
 * Playwright config (task 14.3). Setup, credentials and Clerk testing-token notes: e2e/README.md.
 * Suites skip themselves when their E2E_* credentials are absent, so `npm run test:e2e` is safe anywhere.
 */
import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts/,
  // Specs share seeded data (one lender, one borrower): keep them serial and deterministic.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never", outputFolder: "e2e/playwright-report" }]] : "list",
  outputDir: "e2e/test-results",
  timeout: 180_000, // live suites sign in two Clerk users (may include a device-code step)
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Start the app unless one is already running (or E2E_BASE_URL points at a deployed instance).
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: "npm run dev", url: baseURL, reuseExistingServer: true, timeout: 120_000 },
});
