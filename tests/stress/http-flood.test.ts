/// <reference types="vite/client" />
/** Stress (1)-(3): concurrent signed/unsigned POST /n8n/automation-event. SOC 2 PI1 (idempotent, authenticated writes). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeT, type T } from "../convex/harness";
import { sign } from "../../convex/lib/hmac";
import { triggers } from "../../convex/lib/counters";
import type { Id } from "../../convex/_generated/dataModel";
import { percentile, record, seedPeople, seedTenantRow, seedToolRow, timed } from "./util";

const SECRET = "stress-inbound-secret-0123456789abcdef";
const PATH = "/n8n/automation-event";

beforeEach(() => vi.stubEnv("CONVEX_INBOUND_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

async function seedLoan(t: T) {
  const tenantId = await seedTenantRow(t, "flood");
  const [owner] = await seedPeople(t, tenantId, 1, "owner");
  const [borrower] = await seedPeople(t, tenantId, 1, "borrower");
  const toolId = await seedToolRow(t, tenantId, owner.id);
  const loanId = await t.run((raw) =>
    triggers.wrapDB(raw).db.insert("loans", {
      tenantId,
      toolId,
      ownerId: owner.id,
      borrowerId: borrower.id,
      startDate: "2030-01-01",
      endDate: "2030-01-05",
      status: "approved",
      createdAt: Date.now(),
    }),
  );
  return loanId as Id<"loans">;
}

const count = (t: T) => t.run(async (ctx) => (await ctx.db.query("automationEvents").collect()).length);
const auditCount = (t: T) => t.run(async (ctx) => (await ctx.db.query("auditLog").collect()).length);

type Variant = "valid" | "unsigned" | "tampered" | "stale" | "otherPath";

async function post(t: T, loanId: string, key: string, variant: Variant) {
  const body = JSON.stringify({ idempotencyKey: key, loanId, kind: "reminder", status: "sent", channel: "mock" });
  const now = Math.floor(Date.now() / 1000);
  const ts = variant === "stale" ? now - 400 : now;
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "X-LendLoop-Timestamp": String(ts),
    "X-Idempotency-Key": key,
  };
  if (variant !== "unsigned") {
    headers["X-LendLoop-Signature"] = await sign(SECRET, {
      timestamp: ts,
      method: "POST",
      path: variant === "otherPath" ? "/n8n/workflow-error" : PATH,
      body: variant === "tampered" ? body.replace("sent", "failed") : body,
    });
  }
  const res = await t.fetch(PATH, { method: "POST", headers, body });
  const json = (await res.json()) as { result?: string; error?: string };
  return { status: res.status, json };
}

describe("automation-event flood", () => {
  it("(1) 200 concurrent requests with the SAME idempotency key -> exactly one row, exactly one 'created'", async ({ task }) => {
    const t = makeT();
    const loanId = await seedLoan(t);
    const key = `reminder:${loanId}:2030-02-01`;
    const lat: number[] = [];
    const { result, ms } = await timed(() =>
      Promise.all(
        Array.from({ length: 200 }, async () => {
          const s = performance.now();
          const r = await post(t, loanId, key, "valid");
          lat.push(performance.now() - s);
          return r;
        }),
      ),
    );
    expect(result.every((r) => r.status === 200)).toBe(true);
    const created = result.filter((r) => r.json.result === "created").length;
    const dup = result.filter((r) => r.json.result === "duplicate").length;
    expect(created).toBe(1);
    expect(dup).toBe(199);
    expect(await count(t)).toBe(1);
    lat.sort((a, b) => a - b);
    record(task, "same-key x200", { totalMs: ms, p50: percentile(lat, 50), p95: percentile(lat, 95), p99: percentile(lat, 99), created, dup, rows: 1 });
  });

  it("(2) 200 concurrent requests with distinct (loan, date) keys -> 200 rows, all created", async ({ task }) => {
    const t = makeT();
    const loanId = await seedLoan(t);
    // 200 distinct valid ISO dates: start 2030-01-01 + i days.
    const base = Date.parse("2030-01-01T00:00:00Z");
    const keys = Array.from({ length: 200 }, (_, i) => `reminder:${loanId}:${new Date(base + i * 86_400_000).toISOString().slice(0, 10)}`);
    expect(new Set(keys).size).toBe(200);
    const lat: number[] = [];
    const { result, ms } = await timed(() =>
      Promise.all(
        keys.map(async (key) => {
          const s = performance.now();
          const r = await post(t, loanId, key, "valid");
          lat.push(performance.now() - s);
          return r;
        }),
      ),
    );
    expect(result.every((r) => r.status === 200 && r.json.result === "created")).toBe(true);
    expect(await count(t)).toBe(200);
    lat.sort((a, b) => a - b);
    record(task, "distinct-keys x200", { totalMs: ms, p50: percentile(lat, 50), p95: percentile(lat, 95), p99: percentile(lat, 99), rows: 200 });
  });

  it("(3) 500 unsigned / tampered / stale / other-path requests -> all 401, nothing written", async ({ task }) => {
    const t = makeT();
    const loanId = await seedLoan(t);
    const auditsBefore = await auditCount(t);
    const variants: Variant[] = ["unsigned", "tampered", "stale", "otherPath"];
    const lat: number[] = [];
    const { result, ms } = await timed(() =>
      Promise.all(
        Array.from({ length: 500 }, async (_, i) => {
          const day = new Date(Date.parse("2030-01-01T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10);
          const s = performance.now();
          const r = await post(t, loanId, `reminder:${loanId}:${day}`, variants[i % variants.length]);
          lat.push(performance.now() - s);
          return r;
        }),
      ),
    );
    expect(result.every((r) => r.status === 401)).toBe(true);
    expect(result.every((r) => r.json.error === "UNAUTHORIZED" && r.json.result === undefined)).toBe(true);
    expect(await count(t)).toBe(0);
    expect(await auditCount(t)).toBe(auditsBefore);
    lat.sort((a, b) => a - b);
    record(task, "bad-signature x500", { totalMs: ms, p50: percentile(lat, 50), p95: percentile(lat, 95), p99: percentile(lat, 99), status401: 500, rows: 0 });
  });

  it("(3b) a valid signature replayed on the same path is harmless: idempotent", async () => {
    const t = makeT();
    const loanId = await seedLoan(t);
    const key = `reminder:${loanId}:2030-02-01`;
    const r1 = await post(t, loanId, key, "valid");
    const r2 = await post(t, loanId, key, "valid");
    expect([r1.json.result, r2.json.result]).toEqual(["created", "duplicate"]);
    expect(await count(t)).toBe(1);
  });
});
