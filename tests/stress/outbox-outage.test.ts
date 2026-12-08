/// <reference types="vite/client" />
/** Stress (8): n8n outage. 20 events, every delivery attempt fails -> backoff 1m,5m,30m,2h,6h then `failed`; requeue recovers. SOC 2 A1.2/CC7.4. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { OUTBOX_BACKOFF_MS, OUTBOX_MAX_ATTEMPTS } from "../../convex/lib/contracts";
import { addDays, todayUtc } from "../../convex/lib/dates";
import { as, makeLimitedT, record, seedPeople, seedTenantRow, seedToolRow } from "./util";

const WEBHOOK = "https://n8n.stress.test/webhook/lendloop-loan-event";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("N8N_WEBHOOK_URL", WEBHOOK);
  vi.stubEnv("N8N_INBOUND_SECRET", "stress-outbound-secret");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("(8) outbox under n8n outage", () => {
  it("20 events: retries follow 1m,5m,30m,2h,6h, end `failed`, counter increments; requeue restores delivery", async ({ task }) => {
    const t = makeLimitedT();
    const tenantId = await seedTenantRow(t, "outage");
    const [admin] = await seedPeople(t, tenantId, 1, "admin", { admin: true });
    const [owner] = await seedPeople(t, tenantId, 1, "owner");
    const borrowers = await seedPeople(t, tenantId, 20, "b");
    const start = addDays(todayUtc(), 2);
    const end = addDays(todayUtc(), 3);

    // Outage: every POST fails (alternating network error and HTTP 503).
    const attemptTimes = new Map<string, number[]>();
    let outage = true;
    let calls = 0;
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      calls++;
      const eventId = (JSON.parse(init.body as string) as { eventId: string }).eventId;
      attemptTimes.set(eventId, [...(attemptTimes.get(eventId) ?? []), Date.now()]);
      if (!outage) return new Response(null, { status: 202 });
      if (calls % 2) throw new TypeError("fetch failed");
      return new Response("unavailable", { status: 503 });
    });

    // 20 real loan requests -> 20 outbox rows (loan.requested).
    for (const b of borrowers) {
      const toolId = await seedToolRow(t, tenantId, owner.id, `Tool for ${b.firstName}`);
      await as(t, b).mutation(api.loans.request, { tenantId, toolId, startDate: start, endDate: end });
    }
    const rows = async () => t.run((ctx) => ctx.db.query("outbox").withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId)).collect());
    expect(await rows()).toHaveLength(20);
    const before = await as(t, admin).query(api.dashboard.tenant, { tenantId });
    expect(before.failedDeliveries).toBe(0);

    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const after = await rows();
    expect(after.every((r) => r.status === "failed" && r.attempts === OUTBOX_MAX_ATTEMPTS)).toBe(true);
    expect(after.every((r) => r.lastError !== undefined && !/@/.test(r.lastError))).toBe(true);
    // Per event: exactly 6 attempts, no retry earlier than its documented backoff. (No upper bound: vi.runAllTimers jumps the fake clock coarsely, so late is not meaningful here.)
    expect(attemptTimes.size).toBe(20);
    for (const times of attemptTimes.values()) {
      expect(times).toHaveLength(OUTBOX_MAX_ATTEMPTS);
      OUTBOX_BACKOFF_MS.forEach((ms, i) => {
        const gap = times[i + 1] - times[i];
        expect(gap).toBeGreaterThanOrEqual(ms);
      });
    }
    expect(calls).toBe(20 * OUTBOX_MAX_ATTEMPTS);
    const mirrors = await t.run(async (ctx) => (await ctx.db.query("automationEvents").withIndex("by_tenant_kind_created", (q) => q.eq("tenantId", tenantId).eq("kind", "delivery")).collect()));
    expect(mirrors.every((m) => m.status === "failed")).toBe(true);
    const failedAudits = await t.run(async (ctx) => (await ctx.db.query("auditLog").withIndex("by_tenant_at", (q) => q.eq("tenantId", tenantId)).collect()).filter((a) => a.action === "outbox.failed").length);
    expect(failedAudits).toBe(20);

    const dashFailed = await as(t, admin).query(api.dashboard.tenant, { tenantId });
    expect(dashFailed.failedDeliveries).toBe(20);
    const listed = await as(t, admin).query(api.admin.listFailedAutomation, { tenantId });
    expect(listed.failedDeliveries).toHaveLength(20);

    // Recovery: n8n is back; requeue each failed row as the tenant admin.
    outage = false;
    const ids: Id<"outbox">[] = listed.failedDeliveries.map((f) => f.outboxId);
    for (const outboxId of ids) await as(t, admin).mutation(api.admin.requeueOutbox, { tenantId, outboxId });
    expect((await as(t, admin).query(api.dashboard.tenant, { tenantId })).failedDeliveries).toBe(0);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const recovered = await rows();
    expect(recovered.every((r) => r.status === "delivered" && r.attempts === 1)).toBe(true);
    expect((await as(t, admin).query(api.dashboard.tenant, { tenantId })).failedDeliveries).toBe(0);
    // A delivered row cannot be requeued.
    await expect(as(t, admin).mutation(api.admin.requeueOutbox, { tenantId, outboxId: ids[0] })).rejects.toThrow();

    record(task, "outbox outage x20 events", {
      virtualHours: (OUTBOX_BACKOFF_MS.reduce((a, b) => a + b, 0)) / 3_600_000,
      attemptsPerEvent: OUTBOX_MAX_ATTEMPTS,
      totalFetchCallsIncludingRecovery: calls,
      failedCounterPeak: dashFailed.failedDeliveries,
      recovered: recovered.length,
    });
  }, 300_000);
});
