/** cancelPendingRequestsOf (spec tenancy "Removing a member": cancel the member's pending requests). */
import { describe, expect, it } from "vitest";
import { makeT, type T } from "../harness";
import { triggers } from "../../../convex/lib/counters";
import { cancelPendingRequestsOf } from "../../../convex/model/loanLifecycle";
import type { Id } from "../../../convex/_generated/dataModel";

type Ctx = Parameters<typeof cancelPendingRequestsOf>[0];
const run = <R,>(t: T, fn: (ctx: Ctx) => Promise<R>) => t.run(async (ctx) => fn(triggers.wrapDB(ctx) as Ctx));

async function seed(t: T) {
  return await t.run(async (raw) => {
    const ctx = triggers.wrapDB(raw);
    const now = Date.now();
    const mk = (n: string) =>
      ctx.db.insert("users", { clerkId: `c_${n}`, email: `${n}@x.test`, firstName: n, platformAdmin: false, createdAt: now });
    const owner = await mk("owner");
    const borrower = await mk("borrower");
    const admin = await mk("admin");
    const tenantId = await ctx.db.insert("tenants", { slug: "a", name: "A", publicCatalog: false, createdAt: now });
    const otherTenant = await ctx.db.insert("tenants", { slug: "b", name: "B", publicCatalog: false, createdAt: now });
    const tool = (tid: Id<"tenants">) =>
      ctx.db.insert("tools", {
        tenantId: tid,
        ownerId: owner,
        name: "T",
        category: "hand_tools" as never,
        condition: "good" as never,
        description: "d",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
    const toolA = await tool(tenantId);
    const toolB = await tool(otherTenant);
    return { owner, borrower, admin, tenantId, otherTenant, toolA, toolB };
  });
}

type S = Awaited<ReturnType<typeof seed>>;
const addLoan = (t: T, s: S, tid: Id<"tenants">, toolId: Id<"tools">, status: "pending" | "approved" | "returned") =>
  t.run((raw) =>
    triggers.wrapDB(raw).db.insert("loans", {
      tenantId: tid,
      toolId,
      ownerId: s.owner,
      borrowerId: s.borrower,
      startDate: "2030-01-01",
      endDate: "2030-01-02",
      status,
      createdAt: Date.now(),
    }),
  );

describe("cancelPendingRequestsOf (no seam reached)", () => {
  it("returns 0 and writes nothing when there are no pending requests", async () => {
    const t = makeT();
    const s = await seed(t);
    await addLoan(t, s, s.tenantId, s.toolA, "approved");
    await addLoan(t, s, s.tenantId, s.toolA, "returned");
    expect(await run(t, (ctx) => cancelPendingRequestsOf(ctx, s.tenantId, s.borrower, s.admin))).toBe(0);
    await t.run(async (ctx) => {
      expect(await ctx.db.query("auditLog").collect()).toHaveLength(0);
    });
  });
});

describe("cancelPendingRequestsOf (cancels pending only)", () => {
  it("cancels only that user's pending requests in that tenant, with events and audit", async () => {
    const t = makeT();
    const s = await seed(t);
    const p1 = await addLoan(t, s, s.tenantId, s.toolA, "pending");
    const approved = await addLoan(t, s, s.tenantId, s.toolA, "approved");
    const foreign = await addLoan(t, s, s.otherTenant, s.toolB, "pending");
    expect(await run(t, (ctx) => cancelPendingRequestsOf(ctx, s.tenantId, s.borrower, s.admin))).toBe(1);
    await t.run(async (ctx) => {
      expect((await ctx.db.get("loans", p1))!.status).toBe("cancelled");
      expect((await ctx.db.get("loans", approved))!.status).toBe("approved");
      expect((await ctx.db.get("loans", foreign))!.status).toBe("pending");
      const outbox = await ctx.db.query("outbox").collect();
      expect(outbox.map((o) => o.type)).toEqual(["loan.cancelled"]);
      const audit = (await ctx.db.query("auditLog").collect()).filter((a) => a.action === "loan.cancelled");
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ action: "loan.cancelled", actorId: s.admin, targetId: p1 });
    });
  });
});

describe("cancelPendingRequestsOf (by_tenant_borrower_status batches)", () => {
  it("cancels more than one batch (250) by re-querying the pending range until empty", async () => {
    const t = makeT();
    const s = await seed(t);
    await t.run(async (raw) => {
      const db = triggers.wrapDB(raw).db;
      const base = {
        tenantId: s.tenantId,
        toolId: s.toolA,
        ownerId: s.owner,
        borrowerId: s.borrower,
        startDate: "2030-01-01",
        endDate: "2030-01-02",
        createdAt: Date.now(),
      };
      for (let i = 0; i < 250; i++) await db.insert("loans", { ...base, status: "pending" });
      await db.insert("loans", { ...base, status: "approved" });
    });
    expect(await run(t, (ctx) => cancelPendingRequestsOf(ctx, s.tenantId, s.borrower, s.admin))).toBe(250);
    await t.run(async (ctx) => {
      const pending = await ctx.db
        .query("loans")
        .withIndex("by_tenant_borrower_status", (q) => q.eq("tenantId", s.tenantId).eq("borrowerId", s.borrower).eq("status", "pending"))
        .collect();
      expect(pending).toHaveLength(0);
    });
  }, 30_000);

  it("honours opts.limit so callers can stay bounded", async () => {
    const t = makeT();
    const s = await seed(t);
    for (let i = 0; i < 5; i++) await addLoan(t, s, s.tenantId, s.toolA, "pending");
    expect(await run(t, (ctx) => cancelPendingRequestsOf(ctx, s.tenantId, s.borrower, s.admin, { limit: 3 }))).toBe(3);
    expect(await run(t, (ctx) => cancelPendingRequestsOf(ctx, s.tenantId, s.borrower, s.admin))).toBe(2);
  });
});
