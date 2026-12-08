/** Task 8.1: aggregates match a full recount after randomised operations; rebuildCounters repairs drift. */
import { describe, expect, it } from "vitest";
import { makeT, type T } from "../harness";
import { triggers, loansByStatus, activeTools, membershipsByStatus, outboxByStatus } from "../../../convex/lib/counters";
import { internal } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { mkLoan, mkMembership, mkOutbox, mkTenant, mkTool, mkUser, recount } from "./fixtures";

/** Small deterministic PRNG (mulberry32) so failures are reproducible. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const exact = <K extends string | boolean>(key: K) => ({ lower: { key, inclusive: true }, upper: { key, inclusive: true } });

async function aggregateCounts(t: T, tenantId: Id<"tenants">) {
  return await t.run(async (ctx) => {
    const loans: Record<string, number> = {};
    for (const s of ["pending", "approved", "returned", "declined", "cancelled"])
      loans[s] = await loansByStatus.count(ctx, { namespace: tenantId, bounds: exact(s) });
    return {
      loans,
      activeTools: await activeTools.count(ctx, { namespace: tenantId, bounds: exact(true) }),
      activeMembers: await membershipsByStatus.count(ctx, { namespace: tenantId, bounds: exact("active") }),
      pendingMembers: await membershipsByStatus.count(ctx, { namespace: tenantId, bounds: exact("pending") }),
      failedOutbox: await outboxByStatus.count(ctx, { namespace: tenantId, bounds: exact("failed") }),
    };
  });
}

const LOAN_STATUS = ["pending", "approved", "returned", "declined", "cancelled"] as const;
const MEM_STATUS = ["active", "pending", "removed"] as const;
const OUT_STATUS = ["pending", "delivered", "failed"] as const;

describe("counters vs full recount (random ops)", () => {
  for (const seed of [1, 2, 3, 42]) {
    it(`matches after random inserts/patches/deletes (seed ${seed})`, async () => {
      const t = makeT();
      const rand = rng(seed);
      const pick = <X,>(xs: readonly X[]) => xs[Math.floor(rand() * xs.length)];
      const u = await mkUser(t, "u");
      const tenants = [await mkTenant(t, "a"), await mkTenant(t, "b")];
      const tool = await mkTool(t, tenants[0], u.id);
      const loan = await mkLoan(t, tenants[0], tool, u.id, u.id);

      for (let i = 0; i < 120; i++) {
        const tid = pick(tenants);
        const kind = pick(["loans", "tools", "memberships", "outbox"] as const);
        const op = pick(["insert", "insert", "patch", "delete"] as const);
        await t.run(async (raw) => {
          const db = triggers.wrapDB(raw).db;
          const now = Date.now();
          if (kind === "loans") {
            if (op === "insert")
              await db.insert("loans", { tenantId: tid, toolId: tool, ownerId: u.id, borrowerId: u.id, startDate: "2030-01-01", endDate: "2030-01-02", status: pick(LOAN_STATUS), createdAt: now });
            else {
              const rows = await db.query("loans").withIndex("by_tenant_created", (q) => q.eq("tenantId", tid)).take(50);
              if (!rows.length) return;
              const r = pick(rows);
              if (op === "patch") await db.patch(r._id, { status: pick(LOAN_STATUS) });
              else await db.delete(r._id);
            }
          } else if (kind === "tools") {
            if (op === "insert")
              await db.insert("tools", { tenantId: tid, ownerId: u.id, name: "T", category: "power_tools" as never, condition: "good" as never, description: "d", isActive: rand() < 0.6, createdAt: now, updatedAt: now });
            else {
              const rows = await db.query("tools").withIndex("by_tenant_owner", (q) => q.eq("tenantId", tid)).take(50);
              if (!rows.length) return;
              const r = pick(rows);
              if (op === "patch") await db.patch(r._id, { isActive: !r.isActive });
              else await db.delete(r._id);
            }
          } else if (kind === "memberships") {
            if (op === "insert")
              await db.insert("memberships", { tenantId: tid, userId: u.id, role: "member", trustedLender: false, status: pick(MEM_STATUS), joinedAt: now });
            else {
              const rows = await db.query("memberships").withIndex("by_tenant_status", (q) => q.eq("tenantId", tid)).take(50);
              if (!rows.length) return;
              const r = pick(rows);
              if (op === "patch") await db.patch(r._id, { status: pick(MEM_STATUS) });
              else await db.delete(r._id);
            }
          } else {
            if (op === "insert")
              await db.insert("outbox", { tenantId: tid, eventId: `e${seed}_${i}`, type: "loan.requested" as never, loanId: loan, payload: {}, status: pick(OUT_STATUS), attempts: 0, nextAttemptAt: now, createdAt: now });
            else {
              const rows = await db.query("outbox").withIndex("by_tenant_status", (q) => q.eq("tenantId", tid)).take(50);
              if (!rows.length) return;
              const r = pick(rows);
              if (op === "patch") await db.patch(r._id, { status: pick(OUT_STATUS) });
              else await db.delete(r._id);
            }
          }
        });
      }

      for (const tid of tenants) expect(await aggregateCounts(t, tid)).toEqual(await recount(t, tid));
    }, 120_000);
  }

  it("rebuildCounters repairs drift on every table (writes that bypass triggers)", async () => {
    const t = makeT();
    const u = await mkUser(t, "u");
    const tid = await mkTenant(t, "a");
    const tool = await mkTool(t, tid, u.id);
    const loan = await mkLoan(t, tid, tool, u.id, u.id, { status: "approved" });
    await mkMembership(t, tid, u.id, "admin");
    await mkOutbox(t, tid, loan, 1, "failed");
    // Drift: raw (un-triggered) inserts and a raw status flip.
    await t.run(async (raw) => {
      const now = Date.now();
      await raw.db.insert("loans", { tenantId: tid, toolId: tool, ownerId: u.id, borrowerId: u.id, startDate: "2030-01-01", endDate: "2030-01-02", status: "pending", createdAt: now });
      await raw.db.insert("tools", { tenantId: tid, ownerId: u.id, name: "T", category: "power_tools" as never, condition: "good" as never, description: "d", isActive: true, createdAt: now, updatedAt: now });
      await raw.db.insert("memberships", { tenantId: tid, userId: u.id, role: "member", trustedLender: false, status: "pending", joinedAt: now });
      await raw.db.insert("outbox", { tenantId: tid, eventId: "raw1", type: "loan.requested" as never, loanId: loan, payload: {}, status: "failed", attempts: 0, nextAttemptAt: now, createdAt: now });
    });
    expect(await aggregateCounts(t, tid)).not.toEqual(await recount(t, tid));
    for (const table of ["loans", "tools", "memberships", "outbox"] as const)
      await t.mutation(internal.dashboard.rebuildCounters, { table });
    expect(await aggregateCounts(t, tid)).toEqual(await recount(t, tid));
  });
});
