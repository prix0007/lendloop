import { expect, test } from "@playwright/test";
import { signIn } from "../support/auth";
const D = "/private/tmp/claude-501/s/964709045873/scratchpad";
const name = `Elm Row ${Date.now() % 100000}`;
test("request then approve", async ({ browser }) => {
  test.setTimeout(240_000);
  const a = await browser.newPage();
  await signIn(a, "BORROWER");
  await a.goto("/join");
  const withdraw = a.getByRole("button", { name: "Withdraw request" });
  if (await withdraw.isVisible({ timeout: 5000 }).catch(() => false)) {
    await withdraw.click();
    await a.getByRole("button", { name: "Withdraw", exact: true }).click();
  }
  await a.getByRole("button", { name: "Request a neighbourhood" }).click();
  await a.getByLabel("Neighbourhood name").fill(name);
  await a.getByLabel(/Why this neighbourhood/).fill("Forty houses that already share ladders over the fence.");
  await a.screenshot({ path: `${D}/req_1_form.png`, fullPage: true });
  await a.getByRole("button", { name: "Send for review" }).click();
  await expect(a.getByText(`${name} is waiting for review`)).toBeVisible();
  await a.screenshot({ path: `${D}/req_2_pending.png`, fullPage: true });

  const p = await browser.newPage();
  await signIn(p, "PLATFORM");
  await p.goto("/platform");
  await expect(p.getByRole("button", { name: `Approve ${name}` })).toBeVisible({ timeout: 20_000 });
  await p.getByRole("heading", { name: /Neighbourhood requests/ }).scrollIntoViewIfNeeded();
  await p.screenshot({ path: `${D}/req_3_platform.png`, fullPage: true });
  await p.getByRole("button", { name: `Approve ${name}` }).click();
  await p.getByRole("button", { name: "Approve and create" }).click();
  await expect(p.getByRole("button", { name: `Approve ${name}` })).toHaveCount(0, { timeout: 15_000 });

  await expect(a.getByRole("link", { name: `Open ${name}` }).first()).toBeVisible({ timeout: 15_000 });
  await a.screenshot({ path: `${D}/req_4_approved.png`, fullPage: true });
  await a.getByRole("link", { name: `Open ${name}` }).first().click();
  await a.addLocatorHandler(a.getByRole("button", { name: "Skip tour" }), async (b) => { await b.click(); });
  await expect(a.getByRole("link", { name: "Members" })).toBeVisible({ timeout: 20_000 });
  await a.screenshot({ path: `${D}/req_5_admin.png` });
});
