/**
 * Lending flow (spec tool-listings + tool-lending): lender lists a tool, borrower requests it, lender
 * approves, lender marks it returned. Two isolated browser contexts = two people.
 * Needs: E2E_LENDER_*, E2E_BORROWER_* (members of E2E_TENANT_SLUG, e.g. the seed's "lee" and "sam").
 */
import { expect, test } from "@playwright/test";
import { missingCredentials, TENANT_SLUG } from "./support/env";
import { signedInContext } from "./support/auth";

const skip = missingCredentials("LENDER", "BORROWER");
const base = `/n/${TENANT_SLUG}`;

function isoDay(offsetDays: number): string {
  return new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

test.describe("lending flow", () => {
  test.skip(Boolean(skip), skip ?? "");

  test("list -> request -> approve -> return", async ({ browser }) => {
    const toolName = `E2E Tool ${Date.now()}`;
    const lender = await signedInContext(browser, "LENDER");
    const borrower = await signedInContext(browser, "BORROWER");
    try {
      // Lender lists a tool.
      await lender.page.goto(`${base}/my-listings`);
      await lender.page.getByRole("button", { name: /add|new|list a tool|create/i }).first().click();
      await lender.page.getByLabel(/name/i).first().fill(toolName);
      await lender.page.getByLabel(/description/i).first().fill("Created by the e2e suite");
      await lender.page.getByRole("button", { name: /save|create|add tool|list/i }).last().click();
      await expect(lender.page.getByText(toolName)).toBeVisible();

      // Borrower finds it live (no reload) and requests it.
      await borrower.page.goto(`${base}/tools`);
      await expect(borrower.page.getByText(toolName)).toBeVisible();
      await borrower.page.getByRole("button", { name: `Request ${toolName}` }).click();
      await borrower.page.getByLabel(/start date/i).fill(isoDay(2));
      await borrower.page.getByLabel(/end date/i).fill(isoDay(4));
      await borrower.page.getByRole("button", { name: /send request/i }).click();
      await expect(borrower.page.getByRole("dialog")).toBeHidden();
      await borrower.page.goto(`${base}/my-requests`);
      await expect(borrower.page.getByText(toolName)).toBeVisible();
      await expect(borrower.page.getByText(/pending/i).first()).toBeVisible();

      // Lender sees the request arrive live and approves it.
      await lender.page.goto(`${base}/incoming`);
      const incoming = lender.page.getByRole("listitem").filter({ hasText: toolName }).first();
      await expect(incoming).toBeVisible();
      await lender.page.getByRole("button", { name: `Approve request for ${toolName}` }).click();
      await expect(lender.page.getByRole("button", { name: `Mark ${toolName} returned` })).toBeVisible();

      // Borrower sees the decision without reloading.
      await expect(
        borrower.page.getByRole("listitem").filter({ hasText: toolName }).filter({ hasText: /approved/i }).first(),
      ).toBeVisible();

      // Lender marks it returned (destructive-style actions use a confirm dialog).
      await lender.page.getByRole("button", { name: `Mark ${toolName} returned` }).click();
      const closed = lender.page.getByRole("region", { name: /closed/i });
      await expect(closed.getByRole("listitem").filter({ hasText: toolName }).first()).toBeVisible();
    } finally {
      await lender.context.close();
      await borrower.context.close();
    }
  });

  test("a member cannot see another member's incoming requests", async ({ browser }) => {
    const borrower = await signedInContext(browser, "BORROWER");
    try {
      await borrower.page.goto(`${base}/incoming`);
      // Only requests on the borrower's own tools may appear; the lender's e2e tool must not.
      await expect(borrower.page.getByText(/E2E Tool \d+/)).toHaveCount(0);
    } finally {
      await borrower.context.close();
    }
  });
});
