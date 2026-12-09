/**
 * Clerk sign-in helpers for Playwright without @clerk/testing (not a dependency of this repo).
 *
 * - Clerk "testing tokens" bypass bot detection for automated sign-ins. The official package
 *   appends `__clerk_testing_token=<token>` to every Frontend API request; we do the same with
 *   `page.route`. Create a token with the Backend API (see e2e/README.md) and export it as
 *   E2E_CLERK_TESTING_TOKEN. Without it, sign-in still works on dev instances that do not enforce
 *   bot protection.
 * - Users are real Clerk test users (email + password) created in the dev instance.
 */
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { CLERK_TESTING_TOKEN, credentials, type Role } from "./env";

/** Clerk Frontend API hosts: <instance>.clerk.accounts.dev or a custom clerk.<domain>. */
const CLERK_FAPI = /^https:\/\/[^/]*clerk[^/]*\/v1\//;

export async function attachClerkTestingToken(page: Page): Promise<void> {
  const token = CLERK_TESTING_TOKEN;
  if (!token) return;
  await page.route(CLERK_FAPI, async (route) => {
    const url = new URL(route.request().url());
    url.searchParams.set("__clerk_testing_token", token);
    await route.continue({ url: url.toString() });
  });
}

export async function signIn(page: Page, role: Role): Promise<void> {
  const creds = credentials(role);
  if (!creds) throw new Error(`E2E_${role}_EMAIL / E2E_${role}_PASSWORD are not set`);
  await attachClerkTestingToken(page);
  await page.goto("/sign-in");
  await page.getByLabel(/email address|email or username|identifier/i).first().fill(creds.email);
  await page.getByRole("button", { name: /^continue$/i }).click();
  await page.getByLabel(/^password$/i).fill(creds.password);
  await page.getByRole("button", { name: /^continue$/i }).click();
  await completeDeviceVerification(page);
  // Clerk redirects client-side; poll the URL rather than waiting for a "load" event that never comes.
  await expect(page).not.toHaveURL(/\/sign-in/, { timeout: 30_000 });
}

/**
 * Clerk may ask a "new device" email code after the password (client trust). Test addresses
 * (`+clerk_test@`) accept Clerk's fixed development code 424242, so no inbox is needed.
 */
const CLERK_TEST_OTP = "424242";
async function completeDeviceVerification(page: Page): Promise<void> {
  const otp = page.getByRole("textbox", { name: /enter verification code|verification code|digit 1/i }).first();
  const left = await Promise.race([
    otp.waitFor({ state: "visible", timeout: 10_000 }).then(() => "otp" as const),
    expect(page).not.toHaveURL(/\/sign-in/, { timeout: 10_000 }).then(() => "done" as const),
  ]).catch(() => "done" as const);
  if (left !== "otp") return;
  const onSignIn = () => new URL(page.url()).pathname.startsWith("/sign-in");
  const cont = page.getByRole("button", { name: /^continue$/i });
  const notSent = page.getByText(/need to send a verification code/i);
  const resend = page.getByRole("button", { name: /resend/i });
  for (let attempt = 0; attempt < 3 && onSignIn(); attempt++) {
    // Clerk only accepts a code after one was "sent"; if it says none was, ask for one first.
    if (attempt > 0 || (await notSent.isVisible().catch(() => false))) {
      await expect(resend).toBeEnabled({ timeout: 35_000 }).catch(() => {});
      if (!onSignIn()) return;
      await resend.click({ timeout: 5_000 }).catch(() => {});
      await page.waitForTimeout(1_000);
    }
    if (!onSignIn()) return;
    await otp.click({ timeout: 5_000 }).catch(() => {});
    await page.keyboard.press("ControlOrMeta+a").catch(() => {});
    await page.keyboard.type(CLERK_TEST_OTP);
    // Clerk usually submits on the 6th digit; click Continue only if we are still on the code screen.
    if (onSignIn() && (await cont.isVisible().catch(() => false))) await cont.click({ timeout: 5_000 }).catch(() => {});
    await expect(page).not.toHaveURL(/\/sign-in/, { timeout: 8_000 }).catch(() => {});
  }
}

/** A fresh, signed-in browser context for `role` (isolated cookies: use one per simulated person). */
export async function signedInContext(browser: Browser, role: Role): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, role);
  // First-run onboarding tour (spec onboarding-tour): skip it whenever it shows so it never blocks a
  // flow under test. Skipping is recorded server-side, so this fires at most once per test user.
  await page.addLocatorHandler(page.getByRole("button", { name: "Skip tour" }), async (skip) => {
    await skip.click();
  });
  return { context, page };
}

export async function expectRedirectedToSignIn(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page).toHaveURL(/\/sign-in/);
}
