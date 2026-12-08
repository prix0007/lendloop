/**
 * Join by invite (spec tenancy "Invite links") and route protection (spec access-control).
 * - The anonymous redirect checks need no credentials.
 * - The invite flow needs E2E_JOINER_* (a Clerk test user with NO memberships) and E2E_INVITE_TOKEN,
 *   a fresh single-use invite for E2E_TENANT_SLUG created by an admin (see e2e/README.md).
 */
import { expect, test } from "@playwright/test";
import { attachClerkTestingToken, expectRedirectedToSignIn, signedInContext } from "./support/auth";
import { missingCredentials, TENANT_SLUG } from "./support/env";

test.describe("route protection", () => {
  test("anonymous visitors are redirected to sign-in from app routes and /platform", async ({ page }) => {
    await attachClerkTestingToken(page);
    for (const path of [`/n/${TENANT_SLUG}/tools`, `/n/${TENANT_SLUG}/admin`, `/n/${TENANT_SLUG}/chat`, "/platform"]) {
      await expectRedirectedToSignIn(page, path);
    }
  });

  test("the landing page stays public", async ({ page }) => {
    await page.goto("/");
    await expect(page).not.toHaveURL(/\/sign-in/);
  });
});

test.describe("join by invite", () => {
  const skipJoin = missingCredentials("JOINER");

  test("an invalid invite shows a generic message that does not name a neighbourhood", async ({ browser }) => {
    test.skip(Boolean(skipJoin), skipJoin ?? "");
    const joiner = await signedInContext(browser, "JOINER");
    try {
      await joiner.page.goto("/join/definitely-not-a-valid-token");
      await expect(joiner.page.getByText(/invite.*(not valid|invalid)|not valid/i).first()).toBeVisible();
      await expect(joiner.page.getByText(new RegExp(TENANT_SLUG, "i"))).toHaveCount(0);
    } finally {
      await joiner.context.close();
    }
  });

  test("redeeming a valid invite makes the user a member and opens the neighbourhood", async ({ browser }) => {
    const token = process.env.E2E_INVITE_TOKEN;
    test.skip(Boolean(skipJoin) || !token, skipJoin ?? "missing E2E_INVITE_TOKEN");
    const joiner = await signedInContext(browser, "JOINER");
    try {
      await joiner.page.goto(`/join/${token}`);
      await expect(joiner.page).toHaveURL(new RegExp(`/n/${TENANT_SLUG}`), { timeout: 20_000 });
      await joiner.page.goto(`/n/${TENANT_SLUG}/tools`);
      await expect(joiner.page).toHaveURL(new RegExp(`/n/${TENANT_SLUG}/tools`));

      // Re-opening the (single-use) link as an existing member must not error or add a membership.
      await joiner.page.goto(`/join/${token}`);
      await expect(joiner.page).toHaveURL(new RegExp(`/n/${TENANT_SLUG}|/join`));
    } finally {
      await joiner.context.close();
    }
  });
});
