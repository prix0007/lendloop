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
import { describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const sig = require("./lib/sign.js");
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const load = (f) => JSON.parse(readFileSync(here("./workflows/" + f), "utf8"));
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

const IN_SECRET = "test-inbound-secret-0123456789abcdef-xx";
const OUT_SECRET = "test-convex-secret-0123456789abcdef-xx";
const SITE = "https://example-deployment.convex.site/";

function run(wf, nodeName, { json = {}, binary, env = {}, named = {}, item, runIndex = 0 } = {}) {
  const n = wf.nodes.find((x) => x.name === nodeName);
  expect(n, nodeName).toBeTruthy();
  const input = { json, binary };
  const fn = new AsyncFunction("require", "$input", "$env", "$json", "$", "$runIndex", n.parameters.jsCode);
  const ctx = { helpers: { getBinaryDataBuffer: async () => Buffer.from(binary?.raw ?? "", "utf8") } };
  const dollar = (name) => ({ first: () => ({ json: named[name] }), item: { json: named[name] } });
  void item;
  return fn.call(ctx, require, { first: () => input }, { N8N_INBOUND_SECRET: IN_SECRET, CONVEX_INBOUND_SECRET: OUT_SECRET, CONVEX_SITE_URL: SITE, ...env }, json, dollar, runIndex);
}

const nodeOf = (wf, name) => {
  const n = wf.nodes.find((x) => x.name === name);
  expect(n, name).toBeTruthy();
  return n;
};
/** Renders a "={{ $json.a.b }}" n8n template against a fixture (only plain $json/$env paths). */
const render = (tpl, scope) =>
  String(tpl).replace(/^=/, "").replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, expr) => {
    expect(expr, "unsupported expression").toMatch(/^\$(json|env)(\.[A-Za-z_]\w*)+$/);
    const [root, ...path] = expr.split(".");
    return String(path.reduce((o, k) => o?.[k], scope[root.slice(1)]));
  });
const setField = (wf, nodeName, field) => nodeOf(wf, nodeName).parameters.assignments.assignments.find((a) => a.name === field).value;
const link = (n) => [{ node: n, type: "main", index: 0 }];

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
  it("overdue failed email is written back as failed, channel email, redacted detail", async () => {
    const wf = load("overdue-reminders.json");
    const out = await run(wf, "Build write-back", {
      json: { error: { message: "550 rejected bob@example.test token AbCdEfGhIjKlMnOpQrStUvWxYz123456" } },
      env: { SMTP_ENABLED: "true" },
      named: { "Split loans": { today: "2026-03-06", loan: { loanId: "L1" } } },
    });
    expect(out.json.idempotencyKey).toBe("reminder:L1:2026-03-06");
    const body = JSON.parse(out.json.rawBody);
    expect(body).toMatchObject({ loanId: "L1", kind: "reminder", status: "failed", channel: "email" });
    expect(body.detail).not.toMatch(/bob@example\.test|AbCdEf/);
  });
  it("overdue paging: the first page has no cursor, later pages sign the cursor, and the page cap throws", async () => {
    const wf = load("overdue-reminders.json");
    const [first] = await run(wf, "Sign GET overdue-loans", {});
    expect(first.json.url).not.toContain("?");
    const nextCursor = { endDate: "2026-03-01", loanId: "L9" };
    const [next] = await run(wf, "Sign GET overdue-loans", { json: { nextCursor, loans: [] }, runIndex: 1 });
    const path = "/n8n/overdue-loans?afterEndDate=2026-03-01&afterLoanId=L9";
    expect(next.json.url).toBe("https://example-deployment.convex.site" + path);
    expect(sig.verify(OUT_SECRET, { timestampHeader: next.json.timestamp, signatureHeader: next.json.signature, method: "GET", path, body: "" })).toEqual({ ok: true });
    await expect(run(wf, "Sign GET overdue-loans", { json: { nextCursor }, runIndex: 50 })).rejects.toThrow(/pagination exceeded/);
  });
  it("overdue workflow loops back to signing while nextCursor is set", () => {
    const wf = load("overdue-reminders.json");
    expect(wf.connections["Fetch overdue loans"].main[0]).toEqual([...link("Split loans"), ...link("More pages?")]);
    expect(wf.connections["More pages?"].main[0]).toEqual(link("Sign GET overdue-loans"));
    expect(nodeOf(wf, "More pages?").parameters.conditions.conditions[0].leftValue).toContain("$json.nextCursor");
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
  it("an invalid or missing signature never reaches a send node", () => {
    const wf = load("request-notification.json");
    expect(wf.connections["Loan event webhook"].main).toEqual([link("Verify signature")]);
    expect(wf.connections["Verify signature"].main).toEqual([link("Respond")]);
    expect(wf.connections["Respond"].main).toEqual([link("Signature ok?")]);
    expect(wf.connections["Signature ok?"].main[0]).toEqual(link("By event type"));
    expect(wf.connections["Signature ok?"].main[1] ?? []).toEqual([]);
    const cond = nodeOf(wf, "Signature ok?").parameters.conditions.conditions;
    expect(cond).toHaveLength(1);
    expect(cond[0].leftValue).toBe("={{ $json.ok }}");
    expect(cond[0].operator).toMatchObject({ type: "boolean", operation: "true" });
    expect(nodeOf(wf, "Respond").parameters.options.responseCode).toBe("={{ $json.status }}");
    // no fallback output wired: an item with no known event type is dropped
    expect([undefined, "none"]).toContain(nodeOf(wf, "By event type").parameters.options?.fallbackOutput);
    expect(wf.connections["By event type"].main).toHaveLength(5);
    // graph walk from the webhook that skips the success edge of "Signature ok?"
    const seen = new Set();
    const stack = ["Loan event webhook"];
    while (stack.length) {
      const name = stack.pop();
      if (seen.has(name)) continue;
      seen.add(name);
      (wf.connections[name]?.main ?? []).forEach((outs, i) => {
        if (name === "Signature ok?" && i === 0) return;
        for (const o of outs ?? []) stack.push(o.node);
      });
    }
    expect(seen.has("Send email")).toBe(false);
    expect(seen.has("Mock channel (log)")).toBe(false);
  });
  it("both business workflows route email failures to the write-back as failed", () => {
    for (const f of ["request-notification.json", "overdue-reminders.json"]) {
      const wf = load(f);
      expect(nodeOf(wf, "Send email").onError).toBe("continueErrorOutput");
      const main = wf.connections["Send email"].main;
      expect(main).toHaveLength(2);
      for (const outs of main) {
        expect(outs.length).toBeGreaterThan(0);
        for (const o of outs) expect(o.node).toBe("Build write-back");
      }
    }
  });
  it("business workflows drop successful execution data but keep failures", () => {
    for (const f of ["request-notification.json", "overdue-reminders.json"]) {
      expect(load(f).settings).toMatchObject({ saveDataSuccessExecution: "none", saveDataErrorExecution: "all" });
    }
  });
  it("docker-compose retains n8n execution data for at most 7 days", () => {
    const compose = readFileSync(here("../docker-compose.yml"), "utf8");
    expect(compose).toMatch(/EXECUTIONS_DATA_PRUNE:\s*"true"/);
    expect(compose).toMatch(/EXECUTIONS_DATA_MAX_AGE:\s*"168"/);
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

describe("notification and reminder content, channel routing and addressee", () => {
  const notify = load("request-notification.json");
  const overdue = load("overdue-reminders.json");
  const loan = {
    loanId: "L1", toolName: "Cordless drill", neighbourhoodName: "Elm Street", endDate: "2026-03-05", daysOverdue: 3,
    borrower: { email: "sam@example.test", firstName: "Sam" },
  };

  for (const type of ["requested", "approved", "declined", "cancelled", "returned"]) {
    it(`Compose loan.${type} renders recipient, tool and both dates`, () => {
      const name = "Compose loan." + type;
      const scope = { json: { event: { ...event, type: "loan." + type } } };
      const subject = render(setField(notify, name, "subject"), scope);
      const text = render(setField(notify, name, "text"), scope);
      expect(subject).toContain("Cordless drill");
      for (const want of ["Sam", "Cordless drill", "2026-03-02", "2026-03-05"]) expect(text, want).toContain(want);
      expect(text + subject).not.toMatch(/undefined|\{\{/);
    });
  }
  it("Compose reminder renders borrower, tool, due date and days overdue", () => {
    const scope = { json: { loan } };
    const subject = render(setField(overdue, "Compose reminder", "subject"), scope);
    const text = render(setField(overdue, "Compose reminder", "text"), scope);
    expect(subject).toContain("Cordless drill");
    for (const want of ["Sam", "Cordless drill", "2026-03-05", "3"]) expect(text, want).toContain(want);
  });
  it("channel switch is SMTP_ENABLED === 'true': email, else the mock log", () => {
    for (const wf of [notify, overdue]) {
      const c = nodeOf(wf, "Email configured?").parameters.conditions.conditions;
      expect(c).toHaveLength(1);
      expect(c[0]).toMatchObject({ leftValue: "={{ $env.SMTP_ENABLED }}", rightValue: "true", operator: { operation: "equals" } });
      expect(wf.connections["Email configured?"].main).toEqual([link("Send email"), link("Mock channel (log)")]);
    }
  });
  it("emails go to the event recipient and to the loan borrower", () => {
    expect(nodeOf(notify, "Send email").parameters.toEmail).toBe("={{ $json.event.recipient.email }}");
    expect(nodeOf(overdue, "Send email").parameters.toEmail).toBe("={{ $json.loan.borrower.email }}");
  });
  it("mock channel logs the addressee, channel and composed text", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const approved = { ...event, type: "loan.approved" };
      const compose = (wf, name, scope) => ({ subject: render(setField(wf, name, "subject"), scope), text: render(setField(wf, name, "text"), scope) });
      const n = compose(notify, "Compose loan.approved", { json: { event: approved } });
      await run(notify, "Mock channel (log)", { json: { event: approved, ...n } });
      const r = compose(overdue, "Compose reminder", { json: { loan } });
      await run(overdue, "Mock channel (log)", { json: { loan, ...r } });
      const logged = spy.mock.calls.map((c) => JSON.parse(String(c[0]).replace("[lendloop] notification ", "")));
      expect(logged).toHaveLength(2);
      for (const l of logged) {
        expect(l).toMatchObject({ to: "Sam <sam@example.test>", channel: "mock" });
        expect(l.text).toContain("Cordless drill");
      }
      expect(logged[0].text).toContain("2026-03-02");
      expect(logged[0].text).toContain("2026-03-05");
      expect(logged[1].text).toContain("2026-03-05");
    } finally {
      spy.mockRestore();
    }
  });
});
