/**
 * Two-browser live chat (spec realtime-chat): a message shows up for the other person within 2 s
 * and raises the unread badge, which clears once they open the conversation.
 * Needs E2E_LENDER_* and E2E_BORROWER_* (members of E2E_TENANT_SLUG; both are in the neighbourhood
 * channel, which the seed creates).
 */
import { expect, test } from "@playwright/test";
import { signedInContext } from "./support/auth";
import { missingCredentials, TENANT_SLUG } from "./support/env";

const skip = missingCredentials("LENDER", "BORROWER");
const base = `/n/${TENANT_SLUG}`;
/** Spec budget: delivery within 2 seconds. */
const LIVE_MS = 2_000;

test.describe("live chat", () => {
  test.skip(Boolean(skip), skip ?? "");

  test("message arrives within 2s, unread badge appears and clears", async ({ browser }) => {
    const sender = await signedInContext(browser, "LENDER");
    const receiver = await signedInContext(browser, "BORROWER");
    const text = `hello from e2e ${Date.now()}`;
    try {
      // Receiver sits on another page, so the nav unread badge is the signal.
      await receiver.page.goto(`${base}/tools`);
      const badge = receiver.page.getByTestId("unread-badge").or(receiver.page.getByRole("link", { name: /chat/i }).getByText(/^\d+\+?$/));

      await sender.page.goto(`${base}/chat`);
      await sender.page.getByText(/channel|general|everyone|neighbourhood/i).first().click();
      await sender.page.getByRole("textbox").last().fill(text);
      await sender.page.keyboard.press("Enter");
      await expect(sender.page.getByText(text)).toBeVisible();

      // Unread badge appears live on the receiver (no reload).
      await expect(badge.first()).toBeVisible({ timeout: LIVE_MS });

      // Opening the conversation shows the message within 2 s and clears the badge.
      await receiver.page.goto(`${base}/chat`);
      await receiver.page.getByText(/channel|general|everyone|neighbourhood/i).first().click();
      await expect(receiver.page.getByText(text)).toBeVisible({ timeout: LIVE_MS });
      await expect(badge).toHaveCount(0, { timeout: 5_000 });

      // A reply from the receiver reaches the sender live while both stay on the conversation.
      const reply = `reply from e2e ${Date.now()}`;
      await receiver.page.getByRole("textbox").last().fill(reply);
      await receiver.page.keyboard.press("Enter");
      await expect(sender.page.getByText(reply)).toBeVisible({ timeout: LIVE_MS });
    } finally {
      await sender.context.close();
      await receiver.context.close();
    }
  });

  test("message bodies render as text, never as HTML", async ({ browser }) => {
    const sender = await signedInContext(browser, "LENDER");
    try {
      const payload = `<img src=x onerror="window.__xss=1"> ${Date.now()}`;
      await sender.page.goto(`${base}/chat`);
      await sender.page.getByText(/channel|general|everyone|neighbourhood/i).first().click();
      await sender.page.getByRole("textbox").last().fill(payload);
      await sender.page.keyboard.press("Enter");
      await expect(sender.page.getByText(payload, { exact: false })).toBeVisible();
      expect(await sender.page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    } finally {
      await sender.context.close();
    }
  });
});
