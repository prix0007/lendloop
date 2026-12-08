/// <reference types="vite/client" />
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { makeT, type T } from "../harness";
import { sign } from "../../../convex/lib/hmac";
import { todayUtc, addDays } from "../../../convex/lib/dates";
import { IN_SECRET, OUT_SECRET, seedTenant } from "./fixtures";

beforeEach(() => vi.stubEnv("CONVEX_INBOUND_SECRET", IN_SECRET));
afterEach(() => vi.unstubAllEnvs());

type Opts = {
  secret?: string;
  ts?: number;
  signedPath?: string;
  signedBody?: string;
  key?: string | null;
  omitSignature?: boolean;
};

async function call(t: T, method: "GET" | "POST", path: string, body: unknown, o: Opts = {}) {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const ts = o.ts ?? Math.floor(Date.now() / 1000);
  const headers: Record<string, string> = { "X-LendLoop-Timestamp": String(ts) };
  if (!o.omitSignature) {
    headers["X-LendLoop-Signature"] = await sign(o.secret ?? IN_SECRET, {
      timestamp: ts,
      method,
      path: o.signedPath ?? path,
      body: o.signedBody ?? raw,
    });
  }
  if (method === "POST") {
    headers["content-type"] = "application/json";
    const key = o.key === undefined ? ((body as { idempotencyKey?: string })?.idempotencyKey ?? null) : o.key;
    if (key !== null) headers["X-Idempotency-Key"] = key;
  }
  const res = await t.fetch(path, { method, headers, body: method === "POST" ? raw : undefined });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

const writeBack = (loanId: string, status: "sent" | "failed" = "sent") => ({
  idempotencyKey: `reminder:${loanId}:2030-02-01`,
  loanId,
  kind: "reminder",
  status,
  channel: "mock",
});
const eventCount = (t: T) => t.run(async (ctx) => (await ctx.db.query("automationEvents").take(50)).length);

describe("GET /n8n/overdue-loans", () => {
  const path = "/n8n/overdue-loans";
  it("401 without a valid signature, with no loan data", async () => {
    const t = makeT();
    await seedTenant(t, { status: "approved", endDate: addDays(todayUtc(), -3) });
    const r = await call(t, "GET", path, undefined, { omitSignature: true });
    expect(r.status).toBe(401);
    expect(r.json).toEqual({ error: "UNAUTHORIZED" });
  });

  it("401 for the wrong-direction secret, a stale timestamp, endpoint substitution and a missing server secret", async () => {
    const t = makeT();
    expect((await call(t, "GET", path, undefined, { secret: OUT_SECRET })).status).toBe(401);
    expect((await call(t, "GET", path, undefined, { ts: Math.floor(Date.now() / 1000) - 301 })).status).toBe(401);
    expect((await call(t, "GET", path, undefined, { signedPath: "/n8n/workflow-error" })).status).toBe(401);
    vi.stubEnv("CONVEX_INBOUND_SECRET", "");
    expect((await call(t, "GET", path, undefined)).status).toBe(401);
  });

  it("200 lists an overdue loan with daysOverdue 3; excludes returned and not-yet-due loans", async () => {
    const t = makeT();
    const s = await seedTenant(t, { slug: "a", status: "approved", endDate: addDays(todayUtc(), -3) });
    await seedTenant(t, { slug: "b", status: "returned", endDate: addDays(todayUtc(), -7) });
    await seedTenant(t, { slug: "c", status: "approved", endDate: todayUtc() });
    const r = await call(t, "GET", path, undefined);
    expect(r.status).toBe(200);
    const loans = r.json.loans as Array<Record<string, unknown>>;
    expect(loans).toHaveLength(1);
    expect(loans[0]).toMatchObject({ loanId: s.loanId, daysOverdue: 3, toolName: "Drill" });
    expect(r.json.today).toBe(todayUtc());
    expect(r.json.nextCursor).toBeNull();
  });

  it("signs the paging cursor: resumes after it, rejects a tampered or half-given cursor", async () => {
    const t = makeT();
    const a = await seedTenant(t, { slug: "a", status: "approved", endDate: addDays(todayUtc(), -5) });
    const b = await seedTenant(t, { slug: "b", status: "approved", endDate: addDays(todayUtc(), -3) });
    const cursor = `?afterEndDate=${addDays(todayUtc(), -5)}&afterLoanId=${a.loanId}`;
    const r = await call(t, "GET", path + cursor, undefined);
    expect(r.status).toBe(200);
    expect((r.json.loans as Array<{ loanId: string }>).map((l) => l.loanId)).toEqual([b.loanId]);
    // cursor not covered by the signature
    expect((await call(t, "GET", path + cursor, undefined, { signedPath: path })).status).toBe(401);
    expect((await call(t, "GET", path + "?afterEndDate=" + addDays(todayUtc(), -5), undefined)).status).toBe(400);
    expect((await call(t, "GET", path + "?afterEndDate=nope&afterLoanId=x", undefined)).status).toBe(400);
  });
});

describe("POST /n8n/automation-event", () => {
  const path = "/n8n/automation-event";
  it("200 created, then duplicate for the same key", async () => {
    const t = makeT();
    const s = await seedTenant(t, { status: "approved" });
    const body = writeBack(s.loanId);
    expect(await call(t, "POST", path, body)).toEqual({ status: 200, json: { result: "created" } });
    expect(await call(t, "POST", path, body)).toEqual({ status: 200, json: { result: "duplicate" } });
    expect(await eventCount(t)).toBe(1);
  });

  it("401 on tampered body, wrong path, wrong secret, stale or missing signature — nothing written", async () => {
    const t = makeT();
    const s = await seedTenant(t, { status: "approved" });
    const body = writeBack(s.loanId);
    const now = Math.floor(Date.now() / 1000);
    for (const o of [
      { signedBody: JSON.stringify({ ...body, status: "failed" }) },
      { signedPath: "/n8n/workflow-error" },
      { secret: OUT_SECRET },
      { ts: now - 400 },
      { ts: now + 400 },
      { omitSignature: true },
    ] satisfies Opts[]) {
      expect((await call(t, "POST", path, body, o)).status).toBe(401);
    }
    expect(await eventCount(t)).toBe(0);
  });

  it("400 when the idempotency header is missing or differs from the body key; nothing written", async () => {
    const t = makeT();
    const s = await seedTenant(t, { status: "approved" });
    const body = writeBack(s.loanId);
    expect((await call(t, "POST", path, body, { key: null })).status).toBe(400);
    expect((await call(t, "POST", path, body, { key: `reminder:${s.loanId}:2030-02-02` })).status).toBe(400);
    expect(await eventCount(t)).toBe(0);
  });

  it("400 on an invalid body (bad enum, extra field, wrong type, not JSON, bad key format)", async () => {
    const t = makeT();
    const s = await seedTenant(t, { status: "approved" });
    const good = writeBack(s.loanId);
    for (const bad of [
      { ...good, status: "maybe" },
      { ...good, extra: 1 },
      { ...good, channel: 7 },
      { ...good, idempotencyKey: "reminder:wrong:2030-02-01" },
    ]) {
      expect((await call(t, "POST", path, bad)).status).toBe(400);
    }
    expect((await call(t, "POST", path, undefined, { key: "k" })).status).toBe(400);
    expect(await eventCount(t)).toBe(0);
  });

  it("404 for an unknown loan id", async () => {
    const t = makeT();
    const s = await seedTenant(t, { status: "approved" });
    await t.run((ctx) => ctx.db.delete(s.loanId));
    const r = await call(t, "POST", path, writeBack(s.loanId));
    expect(r.status).toBe(404);
  });
});

describe("POST /n8n/workflow-error", () => {
  const path = "/n8n/workflow-error";
  const body = {
    idempotencyKey: "n8n-error:77",
    workflowName: "Overdue",
    executionId: "77",
    lastNodeExecuted: "Send",
    message: "mail to sam@example.com failed",
  };
  it("200 created then duplicate; stored message is redacted", async () => {
    const t = makeT();
    expect((await call(t, "POST", path, body)).json).toEqual({ result: "created" });
    expect((await call(t, "POST", path, body)).json).toEqual({ result: "duplicate" });
    const rows = await t.run((ctx) => ctx.db.query("automationEvents").take(10));
    expect(rows).toHaveLength(1);
    expect(rows[0].detail).not.toContain("sam@example.com");
  });
  it("401 unsigned and 400 on a mismatched key", async () => {
    const t = makeT();
    expect((await call(t, "POST", path, body, { omitSignature: true })).status).toBe(401);
    expect((await call(t, "POST", path, body, { key: "n8n-error:78" })).status).toBe(400);
    expect(await eventCount(t)).toBe(0);
  });
});
