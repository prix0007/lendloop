/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { makeT } from "../harness";
import { closeLoanThread, createLoanThread, ensureChannel } from "../../../convex/model/chatThreads";

async function seed(t: ReturnType<typeof makeT>) {
  return t.run(async (ctx) => {
    const now = Date.now();
    const mk = (n: string) =>
      ctx.db.insert("users", { clerkId: `c_${n}`, email: `${n}@example.com`, firstName: n, platformAdmin: false, createdAt: now });
    const owner = await mk("o");
    const borrower = await mk("b");
    const tenantId = await ctx.db.insert("tenants", { slug: "elm", name: "Elm", publicCatalog: false, createdAt: now });
    const otherTenant = await ctx.db.insert("tenants", { slug: "oak", name: "Oak", publicCatalog: false, createdAt: now });
    const toolId = await ctx.db.insert("tools", {
      tenantId,
      ownerId: owner,
      name: "Drill",
      category: "other",
      condition: "good",
      description: "d",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    const loanId = await ctx.db.insert("loans", {
      tenantId,
      toolId,
      ownerId: owner,
      borrowerId: borrower,
      startDate: "2030-01-01",
      endDate: "2030-01-02",
      status: "pending",
      createdAt: now,
    });
    return { owner, borrower, tenantId, otherTenant, loanId };
  });
}

describe("chat threads", () => {
  it("createLoanThread is idempotent with owner+borrower participants", async () => {
    const t = makeT();
    const s = await seed(t);
    const out = await t.run(async (ctx) => {
      const loan = (await ctx.db.get(s.loanId))!;
      const a = await createLoanThread(ctx, loan);
      const b = await createLoanThread(ctx, loan);
      const convs = await ctx.db.query("conversations").collect();
      const parts = await ctx.db.query("conversationParticipants").collect();
      return { a, b, convs, parts };
    });
    expect(out.a).toBe(out.b);
    expect(out.convs).toHaveLength(1);
    expect(out.convs[0]).toMatchObject({ kind: "loan", loanId: s.loanId, tenantId: s.tenantId, readOnly: false });
    expect(out.parts.map((p) => p.userId).sort()).toEqual([s.owner, s.borrower].sort());
    expect(out.parts.every((p) => p.conversationId === out.a && p.tenantId === s.tenantId)).toBe(true);
  });

  it("closeLoanThread sets readOnly and is a no-op when absent or repeated", async () => {
    const t = makeT();
    const s = await seed(t);
    const out = await t.run(async (ctx) => {
      await closeLoanThread(ctx, s.loanId);
      const loan = (await ctx.db.get(s.loanId))!;
      const id = await createLoanThread(ctx, loan);
      await closeLoanThread(ctx, s.loanId);
      await closeLoanThread(ctx, s.loanId);
      const audits = await ctx.db.query("auditLog").collect();
      return { conv: (await ctx.db.get(id))!, closes: audits.filter((a) => a.action === "chat.thread_closed").length };
    });
    expect(out.conv.readOnly).toBe(true);
    expect(out.closes).toBe(1);
  });

  it("ensureChannel creates one channel per tenant", async () => {
    const t = makeT();
    const s = await seed(t);
    const out = await t.run(async (ctx) => {
      const a = await ensureChannel(ctx, s.tenantId);
      const b = await ensureChannel(ctx, s.tenantId);
      const c = await ensureChannel(ctx, s.otherTenant);
      const convs = await ctx.db.query("conversations").collect();
      return { a, b, c, convs };
    });
    expect(out.a).toBe(out.b);
    expect(out.c).not.toBe(out.a);
    expect(out.convs).toHaveLength(2);
    expect(out.convs.every((c) => c.kind === "channel" && !c.readOnly)).toBe(true);
  });
});
