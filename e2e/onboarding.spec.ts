/**
 * Onboarding tour (spec onboarding-tour): replay from the help button, step through, dismiss by key.
 * First-run auto-start is covered by tests/ui/app/tour.test.tsx (test users have usually completed it).
 * Needs E2E_LENDER_* (member of E2E_TENANT_SLUG).
 */
import { expect, test } from "@playwright/test";
import { signIn } from "./support/auth";
import { missingCredentials, TENANT_SLUG } from "./support/env";

const skip = missingCredentials("LENDER");
const LENDER_NAME = process.env.E2E_LENDER_FIRST_NAME ?? "Lee";

test.describe("onboarding tour", () => {
  test.skip(Boolean(skip), skip ?? "");

  test("replays from help, highlights the nav step by step, and closes with Escape", async ({ page }) => {
    await signIn(page, "LENDER");
    await page.goto(`/n/${TENANT_SLUG}/tools`);
    const tour = page.getByRole("dialog");
    // A first-run tour may already be open for a fresh user; otherwise replay it from help.
    if (!(await tour.isVisible().catch(() => false))) {
      await page.getByRole("button", { name: "Take the tour" }).click();
    }
    await expect(tour).toBeVisible();
    await expect(tour).toHaveAccessibleName(new RegExp(`^Welcome to .+, ${LENDER_NAME}!$`));
    await expect(tour).toContainText(/Step 1 of \d+/);

    await tour.getByRole("button", { name: "Show me around" }).click();
    await expect(tour).toHaveAccessibleName("Browse tools");
    await expect(tour).toContainText(/Step 2 of \d+/);
    await tour.getByRole("button", { name: "Next" }).click();
    await expect(tour).toHaveAccessibleName("Lend your own tools");
    await tour.getByRole("button", { name: "Back" }).click();
    await expect(tour).toHaveAccessibleName("Browse tools");

    await page.keyboard.press("Escape");
    await expect(tour).toBeHidden();
    // The page is usable again.
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My listings" }).click();
    await expect(page).toHaveURL(new RegExp(`/n/${TENANT_SLUG}/my-listings`));
  });
});
