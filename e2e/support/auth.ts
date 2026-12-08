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
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"), { timeout: 30_000 });
}

/** A fresh, signed-in browser context for `role` (isolated cookies: use one per simulated person). */
export async function signedInContext(browser: Browser, role: Role): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, role);
  return { context, page };
}

export async function expectRedirectedToSignIn(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page).toHaveURL(/\/sign-in/);
}
