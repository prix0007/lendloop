/// <reference types="vite/client" />
/**
 * Stress (6) overlap integrity under concurrent approvals and (7) aggregate consistency after 2,000 random
 * operations through the real mutations. SOC 2 PI1.2/PI1.3 (processing integrity). Runs with real transaction limits.
 * Note: convex-test serialises transactions; real Convex resolves the same race with OCC retries (design D5).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seedRun, type T } from "../convex/harness";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { addDays, overlaps, todayUtc } from "../../convex/lib/dates";
import { readAppError } from "../../convex/lib/errors";
import { as, codeOf, makeLimitedT, record, rng, seedPeople, seedTenantRow, seedToolRow, timed, type Person } from "./util";

// Keep scheduled outbox deliveries from running (no webhook configured; this suite is about DB integrity).
beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval"] }));
afterEach(() => vi.useRealTimers());

describe("(6) overlap integrity", () => {
  it("50 rounds of two concurrent approvals of overlapping loans -> exactly one approved per round", async ({ task }) => {
    const t = makeLimitedT();
    const tenantId = await seedTenantRow(t, "overlap");
    const [owner] = await seedPeople(t, tenantId, 1, "owner");
    const borrowers = await seedPeople(t, tenantId, 100, "b");
    const start = addDays(todayUtc(), 1);
    let ok = 0;
    let conflict = 0;
    const totalMs = await timed(async () => {
      for (let round = 0; round < 50; round++) {
        const toolId = await seedToolRow(t, tenantId, owner.id, `Tool ${round}`);
        const [a, b] = await seedRun(t, async (ctx) => {
          const mk = (borrower: Person, startDate: string, endDate: string) =>
            ctx.db.insert("loans", { tenantId, toolId, ownerId: owner.id, borrowerId: borrower.id, startDate, endDate, status: "pending", createdAt: Date.now() });
          // Overlapping but different ranges (a: days 1-5, b: days 4-8) so overlap, not equality, is what blocks.
          return [await mk(borrowers[round * 2], start, addDays(start, 4)), await mk(borrowers[round * 2 + 1], addDays(start, 3), addDays(start, 7))];
        });
        const results = await Promise.all([
          codeOf(() => as(t, owner).mutation(api.loans.approve, { tenantId, loanId: a })),
          codeOf(() => as(t, owner).mutation(api.loans.approve, { tenantId, loanId: b })),
        ]);
        expect(results.filter((r) => r === "OK")).toHaveLength(1);
        expect(results.filter((r) => r === "CONFLICT")).toHaveLength(1);
        const statuses = await t.run(async (ctx) => [(await ctx.db.get(a))!.status, (await ctx.db.get(b))!.status]);
        expect(statuses.filter((s) => s === "approved")).toHaveLength(1);
        ok += results.filter((r) => r === "OK").length;
        conflict += results.filter((r) => r === "CONFLICT").length;
      }
    });
    record(task, "overlap race x50 rounds", { approved: ok, conflicts: conflict, totalMs: totalMs.ms });
    // Non-overlapping loans on one tool can both be approved concurrently.
    const toolId = await seedToolRow(t, tenantId, owner.id, "Free");
    const [c, d] = await seedRun(t, async (ctx) => {
      const mk = (borrower: Person, s: string, e: string) =>
        ctx.db.insert("loans", { tenantId, toolId, ownerId: owner.id, borrowerId: borrower.id, startDate: s, endDate: e, status: "pending", createdAt: Date.now() });
      return [await mk(borrowers[0], start, addDays(start, 1)), await mk(borrowers[1], addDays(start, 5), addDays(start, 6))];
    });
    const both = await Promise.all([
      codeOf(() => as(t, owner).mutation(api.loans.approve, { tenantId, loanId: c })),
      codeOf(() => as(t, owner).mutation(api.loans.approve, { tenantId, loanId: d })),
    ]);
    expect(both).toEqual(["OK", "OK"]);
  }, 300_000);
});

type Expected = { counts: Record<string, number>; activeMembers: number; pendingMembers: number; activeListings: number; onLoan: number; overdue: number };

async function recount(t: T, tenantId: Id<"tenants">): Promise<Expected> {
  return t.run(async (ctx) => {
    const loans = await ctx.db.query("loans").withIndex("by_tenant_created", (q) => q.eq("tenantId", tenantId)).collect();
    const memberships = await ctx.db.query("memberships").withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId)).collect();
    const tools = await ctx.db.query("tools").withIndex("by_tenant_owner", (q) => q.eq("tenantId", tenantId)).collect();
    const today = todayUtc();
    const counts: Record<string, number> = { pending: 0, approved: 0, declined: 0, cancelled: 0, returned: 0 };
    let onLoan = 0;
    let overdue = 0;
    for (const l of loans) {
      counts[l.status]++;
      if (l.status === "approved" && l.returnedAt === undefined) {
        if (l.startDate <= today) onLoan++;
        if (l.endDate < today) overdue++;
      }
    }
    return {
      counts,
      activeMembers: memberships.filter((m) => m.status === "active").length,
      pendingMembers: memberships.filter((m) => m.status === "pending").length,
      activeListings: tools.filter((x) => x.isActive).length,
      onLoan,
      overdue,
    };
  });
}

describe("(7) aggregate consistency after random operations", () => {
  it("2,000 random create/remove tool, request/approve/decline/cancel/return loan, approve/remove member ops -> dashboard == full recount", async ({ task }) => {
    const t = makeLimitedT();
    const rand = rng(20260101);
    const int = (n: number) => Math.floor(rand() * n);
    const tenantId = await seedTenantRow(t, "chaos");
    const [admin] = await seedPeople(t, tenantId, 1, "admin", { admin: true });
    const actives = await seedPeople(t, tenantId, 60, "act");
    const pendings = await seedPeople(t, tenantId, 60, "pen", { status: "pending" });
    const membershipOf = new Map<Id<"users">, Id<"memberships">>();
    await t.run(async (ctx) => {
      for (const m of await ctx.db.query("memberships").withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId)).collect()) membershipOf.set(m.userId, m._id);
    });
    const everyone = [...actives, ...pendings];
    const personOf = new Map<Id<"users">, Person>(everyone.map((p) => [p.id, p]));
    const tools: { id: Id<"tools">; owner: Person }[] = [];
    const loans: { id: Id<"loans">; owner: Person; borrower: Person }[] = [];
    const tally: Record<string, number> = {};
    const outcomes: Record<string, number> = {};
    const raw: string[] = [];

    const bump = (op: string, code: string) => {
      tally[op] = (tally[op] ?? 0) + 1;
      const k = `${op}:${code}`;
      outcomes[k] = (outcomes[k] ?? 0) + 1;
      if (code.startsWith("RAW:")) raw.push(`${op} ${code}`);
    };
    const pickActive = () => actives[int(actives.length)];
    const start = todayUtc();

    for (let i = 0; i < 5; i++) {
      const owner = actives[i];
      tools.push({ id: await as(t, owner).mutation(api.tools.create, { tenantId, name: `Seed ${i}`, category: "other", condition: "good", description: "d" }), owner });
    }

    async function op() {
      const r = rand();
      if (r < 0.14) {
        const owner = pickActive();
        let id: Id<"tools"> | null = null;
        const code = await codeOf(async () => {
          id = await as(t, owner).mutation(api.tools.create, { tenantId, name: `Tool ${tools.length}`, category: "garden", condition: "fair", description: "d" });
        });
        if (id) tools.push({ id, owner });
        bump("tool.create", code);
      } else if (r < 0.2 && tools.length) {
        const tool = tools[int(tools.length)];
        bump("tool.remove", await codeOf(() => as(t, tool.owner).mutation(api.tools.remove, { tenantId, toolId: tool.id })));
      } else if (r < 0.48 && tools.length) {
        const tool = tools[int(tools.length)];
        const borrower = pickActive();
        const startDate = addDays(start, int(15));
        const endDate = addDays(startDate, int(5));
        let id: Id<"loans"> | null = null;
        const code = await codeOf(async () => {
          id = await as(t, borrower).mutation(api.loans.request, { tenantId, toolId: tool.id, startDate, endDate });
        });
        if (id) loans.push({ id, owner: tool.owner, borrower });
        bump("loan.request", code);
      } else if (r < 0.7 && loans.length) {
        const l = loans[int(loans.length)];
        bump("loan.approve", await codeOf(() => as(t, l.owner).mutation(api.loans.approve, { tenantId, loanId: l.id })));
      } else if (r < 0.76 && loans.length) {
        const l = loans[int(loans.length)];
        bump("loan.decline", await codeOf(() => as(t, l.owner).mutation(api.loans.decline, { tenantId, loanId: l.id })));
      } else if (r < 0.82 && loans.length) {
        const l = loans[int(loans.length)];
        bump("loan.cancel", await codeOf(() => as(t, l.borrower).mutation(api.loans.cancel, { tenantId, loanId: l.id })));
      } else if (r < 0.9 && loans.length) {
        const l = loans[int(loans.length)];
        bump("loan.return", await codeOf(() => as(t, l.owner).mutation(api.loans.markReturned, { tenantId, loanId: l.id })));
      } else if (r < 0.94) {
        const p = pendings[int(pendings.length)];
        bump("member.approve", await codeOf(() => as(t, admin).mutation(api.members.approve, { tenantId, membershipId: membershipOf.get(p.id)! })));
      } else if (r < 0.96) {
        const p = personOf.get(everyone[int(everyone.length)].id)!;
        bump("member.remove", await codeOf(() => as(t, admin).mutation(api.members.remove, { tenantId, membershipId: membershipOf.get(p.id)! })));
      } else {
        bump("idle", "OK"); // nothing to act on yet (empty pool) or the 4% idle slice
      }
    }

    const N = 2000;
    const run = await timed(async () => {
      for (let done = 0; done < N; done += 5) await Promise.all(Array.from({ length: 5 }, () => op()));
    });

    expect(raw).toEqual([]); // every failure must be a typed app error, never a raw exception
    const dash = await as(t, admin).query(api.dashboard.tenant, { tenantId });
    const exp = await recount(t, tenantId);
    expect(dash.loans).toEqual(exp.counts);
    expect(dash.activeMembers).toBe(exp.activeMembers);
    expect(dash.pendingMembers).toBe(exp.pendingMembers);
    expect(dash.activeListings).toBe(exp.activeListings);
    expect(dash.onLoan).toBe(exp.onLoan);
    expect(dash.overdue).toBe(exp.overdue);

    // Domain invariants after the storm.
    const all = await t.run(async (ctx) => ({
      loans: await ctx.db.query("loans").withIndex("by_tenant_created", (q) => q.eq("tenantId", tenantId)).collect(),
      tools: await ctx.db.query("tools").withIndex("by_tenant_owner", (q) => q.eq("tenantId", tenantId)).collect(),
    }));
    const byTool = new Map<string, Doc<"loans">[]>();
    for (const l of all.loans) if (l.status === "approved" && l.returnedAt === undefined) byTool.set(l.toolId, [...(byTool.get(l.toolId) ?? []), l]);
    let overlapViolations = 0;
    for (const group of byTool.values()) for (let a = 0; a < group.length; a++) for (let b = a + 1; b < group.length; b++) if (overlaps(group[a], group[b])) overlapViolations++;
    expect(overlapViolations).toBe(0);
    const pendingPairs = new Set<string>();
    let duplicatePending = 0;
    for (const l of all.loans.filter((x) => x.status === "pending")) {
      const key = `${l.toolId}:${l.borrowerId}`;
      if (pendingPairs.has(key)) duplicatePending++;
      pendingPairs.add(key);
    }
    expect(duplicatePending).toBe(0);
    // A removed tool never keeps a pending request.
    const removedTools = new Set(all.tools.filter((x) => x.deletedAt !== undefined).map((x) => x._id));
    expect(all.loans.filter((l) => l.status === "pending" && removedTools.has(l.toolId))).toHaveLength(0);

    record(task, "random ops x2000", {
      totalMs: run.ms,
      avgMs: run.ms / N,
      loans: all.loans.length,
      tools: all.tools.length,
      ...Object.fromEntries(Object.entries(exp.counts).map(([k, v]) => [`loans_${k}`, v])),
      activeMembers: exp.activeMembers,
      pendingMembers: exp.pendingMembers,
      activeListings: exp.activeListings,
      overlapViolations,
    });
    record(task, "random ops outcome mix", Object.fromEntries(Object.entries(outcomes).sort()));
    // The mix must actually exercise the happy paths and the conflict paths.
    expect((outcomes["loan.approve:OK"] ?? 0) > 20).toBe(true);
    expect((outcomes["loan.request:OK"] ?? 0) > 100).toBe(true);
    expect(readAppError(new Error("x"))).toBeNull();
  }, 900_000);
});
