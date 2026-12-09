/**
 * Role changes take effect live (spec role-management "Role changes take effect immediately").
 * Needs E2E_ADMIN_* (admin of E2E_TENANT_SLUG) and E2E_LENDER_* (plain member). The suite promotes
 * the lender, checks their open session gains admin access without a reload, then demotes them and
 * checks it is lost again, restoring the original state.
 */
import { expect, test, type Page } from "@playwright/test";
import { signedInContext } from "./support/auth";
import { missingCredentials, TENANT_SLUG } from "./support/env";

const skip = missingCredentials("ADMIN", "LENDER");
const base = `/n/${TENANT_SLUG}`;
const LENDER_NAME = process.env.E2E_LENDER_FIRST_NAME ?? "Lee";

async function setRole(adminPage: Page, action: RegExp) {
  await adminPage.goto(`${base}/admin/members`);
  const row = adminPage.getByRole("row").filter({ hasText: LENDER_NAME }).first();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: action }).click();
  // Role changes go through a confirm dialog whose button repeats the verb ("Promote" / "Demote").
  const dialog = adminPage.getByRole("alertdialog").or(adminPage.getByRole("dialog")).first();
  await dialog.getByRole("button", { name: /^(promote|demote|confirm)$/i }).click();
  await expect(dialog).toBeHidden();
}

test.describe("roles take effect live", () => {
  test.skip(Boolean(skip), skip ?? "");

  test("promote then demote a member while their session stays open", async ({ browser }) => {
    const admin = await signedInContext(browser, "ADMIN");
    const member = await signedInContext(browser, "LENDER");
    try {
      // Baseline: the member has no admin data.
      await member.page.goto(`${base}/admin/members`);
      await expect(member.page.getByRole("button", { name: /remove|promote|approve/i })).toHaveCount(0);

      // Promote: the already-open member page gains admin data without a reload.
      await setRole(admin.page, new RegExp(`^promote ${LENDER_NAME}$`, "i"));
      await expect(member.page.getByRole("row").first()).toBeVisible({ timeout: 10_000 });
      await expect(member.page.getByRole("button", { name: /demote|remove/i }).first()).toBeVisible({ timeout: 10_000 });

      // Demote: access disappears live, again without a reload.
      await setRole(admin.page, new RegExp(`^demote ${LENDER_NAME}$`, "i"));
      await expect(member.page.getByRole("button", { name: /demote|remove|promote/i })).toHaveCount(0, { timeout: 10_000 });
    } finally {
      await admin.context.close();
      await member.context.close();
    }
  });

});

test.describe("plain member on admin pages", () => {
  const skipBorrower = missingCredentials("BORROWER");
  test.skip(Boolean(skipBorrower), skipBorrower ?? "");

  test("shows no admin data or actions", async ({ browser }) => {
    const member = await signedInContext(browser, "BORROWER");
    try {
      await member.page.goto(`${base}/admin`);
      await expect(member.page.getByRole("button", { name: /remove|promote|demote|approve|requeue/i })).toHaveCount(0);
      await member.page.goto(`${base}/admin/members`);
      await expect(member.page.getByRole("button", { name: /remove|promote|demote|approve/i })).toHaveCount(0);
    } finally {
      await member.context.close();
    }
  });
});
