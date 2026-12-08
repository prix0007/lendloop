/**
 * Executes the real Code-node source from the committed workflow JSON against stubbed n8n globals,
 * so the spec scenarios for signing, verification, allow-listing, redaction and idempotency keys are
 * covered without a running n8n.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const sig = require("./lib/sign.js");
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const load = (f) => JSON.parse(readFileSync(here("./workflows/" + f), "utf8"));
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

const IN_SECRET = "test-inbound-secret-0123456789abcdef-xx";
const OUT_SECRET = "test-convex-secret-0123456789abcdef-xx";
const SITE = "https://example-deployment.convex.site/";

function run(wf, nodeName, { json = {}, binary, env = {}, named = {}, item } = {}) {
  const n = wf.nodes.find((x) => x.name === nodeName);
  expect(n, nodeName).toBeTruthy();
  const input = { json, binary };
  const fn = new AsyncFunction("require", "$input", "$env", "$json", "$", n.parameters.jsCode);
  const ctx = { helpers: { getBinaryDataBuffer: async () => Buffer.from(binary?.raw ?? "", "utf8") } };
  const dollar = (name) => ({ first: () => ({ json: named[name] }), item: { json: named[name] } });
  void item;
  return fn.call(ctx, require, { first: () => input }, { N8N_INBOUND_SECRET: IN_SECRET, CONVEX_INBOUND_SECRET: OUT_SECRET, CONVEX_SITE_URL: SITE, ...env }, json, dollar);
}

const event = {
  eventId: "7c9e6679-7425-40de-944b-e07fc1f90ae7", type: "loan.approved", occurredAt: "2026-03-01T09:00:00.000Z",
  loan: { id: "j57abc", startDate: "2026-03-02", endDate: "2026-03-05" }, tool: { name: "Cordless drill" },
  neighbourhood: { name: "Elm Street" }, recipient: { email: "sam@example.test", firstName: "Sam" }, actor: { firstName: "Alex" },
};
const PATH = "/webhook/lendloop-loan-event";
const signedHeaders = (body, secret = IN_SECRET, ts = Math.floor(Date.now() / 1000), path = PATH) => ({
  "x-lendloop-timestamp": String(ts), "x-lendloop-signature": sig.sign(secret, ts, "POST", path, body),
});

describe("request-notification: Verify signature", () => {
  const wf = load("request-notification.json");
  const verify = (headers, raw) => run(wf, "Verify signature", { json: { headers }, binary: { raw } });

  it("accepts a correctly signed event and returns the allow-listed copy (202)", async () => {
    const raw = JSON.stringify({ ...event, extra: "dropped", recipient: { ...event.recipient, phone: "dropped" } });
    const [out] = await verify(signedHeaders(raw), raw);
    expect(out.json.ok).toBe(true);
    expect(out.json.status).toBe(202);
    expect(out.json.event).toEqual(event);
  });
  it("401 for a missing signature", async () => {
    const raw = JSON.stringify(event);
    const h = signedHeaders(raw);
    delete h["x-lendloop-signature"];
    expect((await verify(h, raw))[0].json).toEqual({ ok: false, status: 401 });
  });
  it("401 for a tampered body, wrong path, wrong-direction secret, stale timestamp", async () => {
    const raw = JSON.stringify(event);
    expect((await verify(signedHeaders(raw), raw.replace("drill", "drilL")))[0].json.status).toBe(401);
    expect((await verify(signedHeaders(raw, IN_SECRET, undefined, "/webhook/other"), raw))[0].json.status).toBe(401);
    expect((await verify(signedHeaders(raw, OUT_SECRET), raw))[0].json.status).toBe(401);
    const stale = Math.floor(Date.now() / 1000) - 301;
    expect((await verify(signedHeaders(raw, IN_SECRET, stale), raw))[0].json.status).toBe(401);
  });
  it("fails closed when the secret is not configured", async () => {
    const raw = JSON.stringify(event);
    const r = await run(wf, "Verify signature", { json: { headers: signedHeaders(raw) }, binary: { raw }, env: { N8N_INBOUND_SECRET: "" } });
    expect(r[0].json.status).toBe(401);
  });
  it("400 for a validly signed but malformed body", async () => {
    for (const raw of ["not json", JSON.stringify({ ...event, type: "loan.exploded" }), JSON.stringify({ ...event, tool: {} })]) {
      expect((await verify(signedHeaders(raw), raw))[0].json).toEqual({ ok: false, status: 400 });
    }
  });
  it("never leaks the failure reason", async () => {
    const [out] = await verify({}, "{}");
    expect(Object.keys(out.json).sort()).toEqual(["ok", "status"]);
  });
});

describe("write-back builders", () => {
  it("notification write-back is signed with the Convex-inbound secret and keyed notify:<eventId>", async () => {
    const wf = load("request-notification.json");
    const out = await run(wf, "Build write-back", { json: {}, named: { "Verify signature": { event } } });
    const j = out.json;
    expect(j.url).toBe("https://example-deployment.convex.site/n8n/automation-event");
    expect(j.idempotencyKey).toBe("notify:" + event.eventId);
    expect(JSON.parse(j.rawBody)).toEqual({ idempotencyKey: j.idempotencyKey, loanId: "j57abc", kind: "notification", status: "sent", channel: "mock" });
    expect(j.signature).toBe("sha256=" + createHmac("sha256", OUT_SECRET).update(`${j.timestamp}.POST./n8n/automation-event.${j.rawBody}`).digest("hex"));
  });
  it("failed email is written back as failed, channel email, redacted detail", async () => {
    const wf = load("request-notification.json");
    const out = await run(wf, "Build write-back", {
      json: { error: { message: "550 rejected sam@example.test for secret AbCdEfGhIjKlMnOpQrStUvWxYz123456" } },
      named: { "Verify signature": { event } }, env: { SMTP_ENABLED: "true" },
    });
    const body = JSON.parse(out.json.rawBody);
    expect(body.status).toBe("failed");
    expect(body.channel).toBe("email");
    expect(body.detail).not.toMatch(/sam@example\.test|AbCdEf/);
  });
  it("reminder write-back is keyed reminder:<loanId>:<date>", async () => {
    const wf = load("overdue-reminders.json");
    const out = await run(wf, "Build write-back", { json: {}, named: { "Split loans": { today: "2026-03-06", loan: { loanId: "L1" } } } });
    expect(out.json.idempotencyKey).toBe("reminder:L1:2026-03-06");
    expect(JSON.parse(out.json.rawBody)).toMatchObject({ loanId: "L1", kind: "reminder", status: "sent" });
  });
  it("overdue GET is signed with an empty body", async () => {
    const wf = load("overdue-reminders.json");
    const [out] = await run(wf, "Sign GET overdue-loans", {});
    expect(out.json.url).toBe("https://example-deployment.convex.site/n8n/overdue-loans");
    expect(sig.verify(OUT_SECRET, { timestampHeader: out.json.timestamp, signatureHeader: out.json.signature, method: "GET", path: "/n8n/overdue-loans", body: "" })).toEqual({ ok: true });
  });
  it("Split loans emits one item per loan, capped at 200, and rejects bad shapes", async () => {
    const wf = load("overdue-reminders.json");
    const loans = Array.from({ length: 250 }, (_, i) => ({ loanId: "L" + i }));
    const out = await run(wf, "Split loans", { json: { today: "2026-03-06", loans } });
    expect(out).toHaveLength(200);
    await expect(run(wf, "Split loans", { json: { today: "x", loans: [] } })).rejects.toThrow();
  });
});

describe("error-handler", () => {
  const wf = load("error-handler.json");
  it("reports only redacted facts under n8n-error:<executionId>, signed", async () => {
    const [out] = await run(wf, "Redact and sign", {
      json: { execution: { id: "42", lastNodeExecuted: "Send email", error: { message: "failed for sam@example.test " + "x".repeat(900) } }, workflow: { name: "LendLoop: request notification" } },
    });
    const body = JSON.parse(out.json.rawBody);
    expect(body.idempotencyKey).toBe("n8n-error:42");
    expect(Object.keys(body).sort()).toEqual(["executionId", "idempotencyKey", "lastNodeExecuted", "message", "workflowName"]);
    expect(body.message).not.toContain("sam@example.test");
    expect(body.message.length).toBeLessThanOrEqual(500);
    expect(out.json.url.endsWith("/n8n/workflow-error")).toBe(true);
    expect(sig.verify(OUT_SECRET, { timestampHeader: out.json.timestamp, signatureHeader: out.json.signature, method: "POST", path: "/n8n/workflow-error", body: out.json.rawBody })).toEqual({ ok: true });
  });
});

describe("workflow structure and hygiene", () => {
  const files = ["request-notification.json", "overdue-reminders.json", "error-handler.json"];
  it("network nodes retry 3x with 5s waits", () => {
    for (const f of files) {
      for (const n of load(f).nodes.filter((x) => x.type === "n8n-nodes-base.httpRequest")) {
        expect([f, n.name, n.retryOnFail, n.maxTries, n.waitBetweenTries]).toEqual([f, n.name, true, 3, 5000]);
      }
    }
  });
  it("business workflows name the error workflow; the handler does not", () => {
    for (const f of files.slice(0, 2)) expect(load(f).settings.errorWorkflow).toBe(load("error-handler.json").id);
    expect(load("error-handler.json").settings.errorWorkflow).toBeUndefined();
  });
  it("overdue run is scheduled 09:00 UTC with a manual trigger", () => {
    const wf = load("overdue-reminders.json");
    expect(JSON.stringify(wf.nodes.find((n) => n.type === "n8n-nodes-base.scheduleTrigger").parameters)).toContain("0 9 * * *");
    expect(wf.settings.timezone).toBe("UTC");
    expect(wf.nodes.some((n) => n.type === "n8n-nodes-base.manualTrigger")).toBe(true);
  });
  it("webhook responds via Respond node and keeps the raw body for signature checks", () => {
    const hook = load("request-notification.json").nodes.find((n) => n.type === "n8n-nodes-base.webhook");
    expect(hook.parameters.responseMode).toBe("responseNode");
    expect(hook.parameters.options.rawBody).toBe(true);
  });
  it("committed workflows are up to date with the generator and pass the snippet check", () => {
    execFileSync("node", [here("./scripts/build-workflows.mjs"), "--check"], { stdio: "pipe" });
    execFileSync("node", [here("./scripts/check-snippets.mjs")], { stdio: "pipe" });
  });
  it("contain no secret values: env references only", () => {
    for (const f of [...files, "startup-check.json"]) {
      const text = readFileSync(here("./workflows/" + f), "utf8");
      expect(text).not.toContain(IN_SECRET);
      expect(text).not.toMatch(/"(password|apiKey|token|secret)"\s*:\s*"[^"]/i);
      expect(text).toContain("$env.");
    }
  });
});
