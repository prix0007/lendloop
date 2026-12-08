/** tool-lending: request, transitions, overlap, concurrency; loan-notifications events; audit; read-only threads. */
import { describe, expect, it } from "vitest";
import { makeT, type T } from "../harness";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { triggers } from "../../../convex/lib/counters";
import { addLoan, as, code, day, seed, type S } from "./fixtures";

const arg = (s: S, extra: object = {}) => ({ tenantId: s.tenantId, toolId: s.toolId, startDate: day(1), endDate: day(4), ...extra });

async function snapshot(t: T) {
  return await t.run(async (ctx) => ({
    loans: await ctx.db.query("loans").collect(),
    outbox: await ctx.db.query("outbox").collect(),
    audit: await ctx.db.query("auditLog").collect(),
    conversations: await ctx.db.query("conversations").collect(),
    deliveries: (await ctx.db.query("automationEvents").collect()).filter((e) => e.kind === "delivery"),
  }));
}

describe("loans.request", () => {
  it("creates a pending loan, thread, loan.requested event for the owner, and audit", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await as(t, s.borrower).mutation(api.loans.request, arg(s));
    const snap = await snapshot(t);
    expect(snap.loans).toHaveLength(1);
    expect(snap.loans[0]).toMatchObject({ _id: id, status: "pending", borrowerId: s.borrower.id, ownerId: s.owner.id });
    expect(snap.outbox).toHaveLength(1);
    const ob = snap.outbox[0]!;
    expect(ob.type).toBe("loan.requested");
    expect(ob.payload.recipient.email).toBe(s.owner.email);
    expect(ob.payload.neighbourhood.name).toBe("Alpha");
    expect(snap.conversations.filter((c) => c.kind === "loan" && c.loanId === id)).toHaveLength(1);
    const a = snap.audit.find((x) => x.action === "loan.requested")!;
    expect(a).toMatchObject({ actorId: s.borrower.id, targetId: id, tenantId: s.tenantId });
    expect(JSON.stringify(a.metadata)).not.toContain("@");
  });

  it("non-member (other tenant) and unauthenticated callers are refused", async () => {
    const t = makeT();
    const s = await seed(t);
    expect(await code(as(t, s.outsider).mutation(api.loans.request, arg(s)))).toBe("NOT_FOUND");
    expect(await code(t.mutation(api.loans.request, arg(s)))).toBe("UNAUTHENTICATED");
    // tool of another tenant addressed through our tenant id
    expect(await code(as(t, s.borrower).mutation(api.loans.request, arg(s, { toolId: s.foreignToolId })))).toBe("NOT_FOUND");
    expect(await code(as(t, s.platform).mutation(api.loans.request, arg(s)))).toBe("NOT_FOUND");
    expect((await snapshot(t)).loans).toHaveLength(0);
  });

  it("refuses own tool (INVALID_INPUT) and inactive tool (NOT_FOUND)", async () => {
    const t = makeT();
    const s = await seed(t);
    expect(await code(as(t, s.owner).mutation(api.loans.request, arg(s)))).toBe("INVALID_INPUT");
    expect(await code(as(t, s.borrower).mutation(api.loans.request, arg(s, { toolId: s.inactiveToolId })))).toBe("NOT_FOUND");
  });

  it.each([
    ["start in the past", { startDate: day(-1), endDate: day(2) }],
    ["end before start", { startDate: day(3), endDate: day(2) }],
    ["31 days", { startDate: day(1), endDate: day(31) }],
    ["start 91 days ahead", { startDate: day(91), endDate: day(92) }],
    ["malformed", { startDate: "tomorrow", endDate: day(2) }],
    ["impossible date", { startDate: "2030-02-31", endDate: "2030-03-01" }],
  ])("date validation: %s", async (_n, dates) => {
    const t = makeT();
    const s = await seed(t);
    expect(await code(as(t, s.borrower).mutation(api.loans.request, arg(s, dates)))).toBe("INVALID_INPUT");
    expect((await snapshot(t)).loans).toHaveLength(0);
  });

  it("accepts the boundaries: today, exactly 30 days, start +90", async () => {
    const t = makeT();
    const s = await seed(t);
    await as(t, s.borrower).mutation(api.loans.request, arg(s, { startDate: day(0), endDate: day(29) }));
    await as(t, s.other).mutation(api.loans.request, arg(s, { startDate: day(90), endDate: day(90) }));
    expect((await snapshot(t)).loans).toHaveLength(2);
  });

  it("one pending per tool per borrower (CONFLICT), another borrower may still request", async () => {
    const t = makeT();
    const s = await seed(t);
    await as(t, s.borrower).mutation(api.loans.request, arg(s));
    expect(await code(as(t, s.borrower).mutation(api.loans.request, arg(s)))).toBe("CONFLICT");
    await as(t, s.other).mutation(api.loans.request, arg(s));
    expect((await snapshot(t)).loans).toHaveLength(2);
  });

  it("11th request in an hour is RATE_LIMITED and creates no loan", async () => {
    const t = makeT();
    const s = await seed(t);
    const tools: Id<"tools">[] = await t.run(async (raw) => {
      const ctx = triggers.wrapDB(raw);
      const ids: Id<"tools">[] = [];
      for (let i = 0; i < 11; i++) {
        ids.push(
          await ctx.db.insert("tools", {
            tenantId: s.tenantId, ownerId: s.owner.id, name: `T${i}`, category: "other", condition: "good",
            description: "d", isActive: true, createdAt: 1, updatedAt: 1,
          }),
        );
      }
      return ids;
    });
    const b = as(t, s.borrower);
    for (let i = 0; i < 10; i++) await b.mutation(api.loans.request, arg(s, { toolId: tools[i] }));
    expect(await code(b.mutation(api.loans.request, arg(s, { toolId: tools[10] })))).toBe("RATE_LIMITED");
    expect((await snapshot(t)).loans).toHaveLength(10);
  });
});

describe("transitions", () => {
  it("owner approves: approved, decidedAt, loan.approved to borrower, audit, thread stays open", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await as(t, s.borrower).mutation(api.loans.request, arg(s));
    await as(t, s.owner).mutation(api.loans.approve, { tenantId: s.tenantId, loanId: id });
    const snap = await snapshot(t);
    expect(snap.loans[0]).toMatchObject({ status: "approved" });
    expect(snap.loans[0]!.decidedAt).toBeTypeOf("number");
    const approved = snap.outbox.filter((o) => o.type === "loan.approved");
    expect(approved).toHaveLength(1);
    expect(snap.outbox).toHaveLength(2); // requested + approved
    expect(approved[0]!.payload.recipient.email).toBe(s.borrower.email);
    expect(snap.audit.find((a) => a.action === "loan.approved")).toMatchObject({
      actorId: s.owner.id, metadata: { from: "pending", to: "approved" },
    });
    expect(snap.conversations.find((c) => c.loanId === id)!.readOnly).toBe(false);
  });

  it("decline: declined, event to borrower, thread read-only", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await as(t, s.borrower).mutation(api.loans.request, arg(s));
    await as(t, s.owner).mutation(api.loans.decline, { tenantId: s.tenantId, loanId: id });
    const snap = await snapshot(t);
    expect(snap.loans[0]!.status).toBe("declined");
    expect(snap.outbox.find((o) => o.type === "loan.declined")!.payload.recipient.email).toBe(s.borrower.email);
    expect(snap.conversations.find((c) => c.loanId === id)!.readOnly).toBe(true);
  });

  it("cancel by borrower: cancelled, event to owner, thread read-only; others get NOT_FOUND", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await as(t, s.borrower).mutation(api.loans.request, arg(s));
    const a = { tenantId: s.tenantId, loanId: id };
    expect(await code(as(t, s.owner).mutation(api.loans.cancel, a))).toBe("NOT_FOUND");
    expect(await code(as(t, s.other).mutation(api.loans.cancel, a))).toBe("NOT_FOUND");
    expect(await code(as(t, s.admin).mutation(api.loans.cancel, a))).toBe("NOT_FOUND");
    await as(t, s.borrower).mutation(api.loans.cancel, a);
    const snap = await snapshot(t);
    expect(snap.loans[0]!.status).toBe("cancelled");
    expect(snap.outbox.find((o) => o.type === "loan.cancelled")!.payload.recipient.email).toBe(s.owner.email);
    expect(snap.conversations.find((c) => c.loanId === id)!.readOnly).toBe(true);
  });

  it("markReturned: owner only; sets returnedAt, event to borrower, thread read-only", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await as(t, s.borrower).mutation(api.loans.request, arg(s));
    const a = { tenantId: s.tenantId, loanId: id };
    await as(t, s.owner).mutation(api.loans.approve, a);
    expect(await code(as(t, s.borrower).mutation(api.loans.markReturned, a))).toBe("NOT_FOUND");
    await as(t, s.owner).mutation(api.loans.markReturned, a);
    const snap = await snapshot(t);
    expect(snap.loans[0]!.status).toBe("returned");
    expect(snap.loans[0]!.returnedAt).toBeTypeOf("number");
    expect(snap.outbox.find((o) => o.type === "loan.returned")!.payload.recipient.email).toBe(s.borrower.email);
    expect(snap.conversations.find((c) => c.loanId === id)!.readOnly).toBe(true);
  });

  it("only the owner may approve/decline (borrower, member, admin, platform admin → NOT_FOUND)", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await addLoan(t, s);
    const a = { tenantId: s.tenantId, loanId: id };
    for (const u of [s.borrower, s.other, s.admin, s.platform]) {
      expect(await code(as(t, u).mutation(api.loans.approve, a))).toBe("NOT_FOUND");
      expect(await code(as(t, u).mutation(api.loans.decline, a))).toBe("NOT_FOUND");
    }
    expect(await code(as(t, s.outsider).mutation(api.loans.approve, a))).toBe("NOT_FOUND");
    expect(await code(t.mutation(api.loans.approve, a))).toBe("UNAUTHENTICATED");
    expect((await snapshot(t)).loans[0]!.status).toBe("pending");
  });

  it("cross-tenant loan id with own tenant id is NOT_FOUND", async () => {
    const t = makeT();
    const s = await seed(t);
    const foreign = await addLoan(t, s, { tenantId: s.otherTenantId, toolId: s.foreignToolId });
    expect(await code(as(t, s.owner).mutation(api.loans.approve, { tenantId: s.tenantId, loanId: foreign }))).toBe("NOT_FOUND");
  });

  const matrix: Array<[string, "approve" | "decline" | "cancel" | "markReturned", "pending" | "approved" | "declined" | "cancelled" | "returned"]> = [];
  for (const action of ["approve", "decline", "cancel", "markReturned"] as const) {
    const legal = action === "markReturned" ? "approved" : "pending";
    for (const st of ["pending", "approved", "declined", "cancelled", "returned"] as const) {
      if (st !== legal) matrix.push([`${action} on ${st}`, action, st]);
    }
  }
  it.each(matrix)("illegal transition %s → CONFLICT, loan unchanged, no event", async (_n, action, status) => {
    const t = makeT();
    const s = await seed(t);
    const id = await addLoan(t, s, { status });
    const actor = action === "cancel" ? s.borrower : s.owner;
    expect(await code(as(t, actor).mutation(api.loans[action], { tenantId: s.tenantId, loanId: id }))).toBe("CONFLICT");
    const snap = await snapshot(t);
    expect(snap.loans[0]!.status).toBe(status);
    expect(snap.outbox).toHaveLength(0);
    expect(snap.audit).toHaveLength(0);
  });
});

describe("overlap", () => {
  const range = (a: number, b: number) => ({ startDate: day(a), endDate: day(b) });

  it("overlap is refused (CONFLICT, stays pending); touching end day overlaps", async () => {
    const t = makeT();
    const s = await seed(t);
    await addLoan(t, s, { status: "approved", ...range(10, 12) });
    const p = await addLoan(t, s, { ...range(12, 14), borrower: s.other });
    const before = await snapshot(t);
    expect(await code(as(t, s.owner).mutation(api.loans.approve, { tenantId: s.tenantId, loanId: p }))).toBe("CONFLICT");
    const after = await snapshot(t);
    expect(after.loans.find((l) => l._id === p)!.status).toBe("pending");
    expect(after.outbox).toEqual(before.outbox);
    expect(after.outbox).toHaveLength(0);
    expect(after.audit).toEqual(before.audit);
    expect(after.deliveries).toHaveLength(before.deliveries.length);
  });

  it("adjacent ranges are allowed; other pending requests are untouched", async () => {
    const t = makeT();
    const s = await seed(t);
    await addLoan(t, s, { status: "approved", ...range(10, 12) });
    const adj = await addLoan(t, s, { ...range(13, 15), borrower: s.other });
    const overl = await addLoan(t, s, { ...range(11, 14) });
    await as(t, s.owner).mutation(api.loans.approve, { tenantId: s.tenantId, loanId: adj });
    const loans = (await snapshot(t)).loans;
    expect(loans.find((l) => l._id === adj)!.status).toBe("approved");
    expect(loans.find((l) => l._id === overl)!.status).toBe("pending");
  });

  it("returned / other-tool loans do not block", async () => {
    const t = makeT();
    const s = await seed(t);
    await addLoan(t, s, { status: "returned", returnedAt: 1, ...range(10, 12) });
    const p = await addLoan(t, s, range(10, 12));
    await as(t, s.owner).mutation(api.loans.approve, { tenantId: s.tenantId, loanId: p });
  });

  it("concurrent approvals of overlapping loans: exactly one succeeds, 20 times", async () => {
    // convex-test runs mutations serially (each is atomic), which is the same isolation
    // Convex gives via OCC: the second approval always observes the first one's write.
    for (let i = 0; i < 20; i++) {
      const t = makeT();
      const s = await seed(t);
      const a = await addLoan(t, s, range(10, 12));
      const b = await addLoan(t, s, { ...range(11, 13), borrower: s.other });
      const o = as(t, s.owner);
      const results = await Promise.allSettled([
        o.mutation(api.loans.approve, { tenantId: s.tenantId, loanId: a }),
        o.mutation(api.loans.approve, { tenantId: s.tenantId, loanId: b }),
      ]);
      const ok = results.filter((r) => r.status === "fulfilled");
      const bad = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(ok).toHaveLength(1);
      expect(bad).toHaveLength(1);
      expect((bad[0]!.reason as { data: { code: string } }).data.code).toBe("CONFLICT");
      const snap = await snapshot(t);
      expect(snap.loans.filter((l) => l.status === "approved")).toHaveLength(1);
      expect(snap.outbox.filter((o) => o.type === "loan.approved")).toHaveLength(1);
      expect(snap.audit.filter((a) => a.action === "loan.approved")).toHaveLength(1);
    }
  });
});

describe("admin.resolveOrphanedLoan (PI1.2)", () => {
  const range = (a: number, b: number) => ({ startDate: day(a), endDate: day(b) });
  const removeOwner = (t: T, s: S) =>
    t.run(async (ctx) => {
      const m = await ctx.db
        .query("memberships")
        .withIndex("by_tenant_user", (q) => q.eq("tenantId", s.tenantId).eq("userId", s.owner.id))
        .unique();
      await ctx.db.patch(m!._id, { status: "removed" });
    });
  const resolve = (t: T, s: S, u: S["admin"], loanId: Id<"loans">) =>
    as(t, u).mutation(api.admin.resolveOrphanedLoan, { tenantId: s.tenantId, loanId, reason: "owner left" });

  it("after the owner is removed, an admin can mark the approved loan returned (audited, event to the borrower)", async () => {
    const t = makeT();
    const s = await seed(t);
    const loanId = await addLoan(t, s, { status: "approved", ...range(-5, -2) });
    await removeOwner(t, s);
    await resolve(t, s, s.admin, loanId);
    const snap = await snapshot(t);
    const loan = snap.loans.find((l) => l._id === loanId)!;
    expect(loan.status).toBe("returned");
    expect(loan.returnedAt).toBeDefined();
    const ev = snap.outbox.find((o) => o.type === "loan.returned")!;
    expect(ev.payload.recipient.email).toBe(s.borrower.email);
    const a = snap.audit.find((x) => x.action === "loan.returned")!;
    expect(a).toMatchObject({ actorId: s.admin.id, targetId: loanId, tenantId: s.tenantId });
    expect(a.metadata).toMatchObject({ from: "approved", to: "returned", byAdmin: true, reason: "owner left", oversight: false });
  });

  it("an admin cannot resolve a loan whose owner is still active (CONFLICT); non-approved is CONFLICT too", async () => {
    const t = makeT();
    const s = await seed(t);
    const loanId = await addLoan(t, s, { status: "approved", ...range(-5, -2) });
    expect(await code(resolve(t, s, s.admin, loanId))).toBe("CONFLICT");
    await removeOwner(t, s);
    const pending = await addLoan(t, s, range(1, 2));
    expect(await code(resolve(t, s, s.admin, pending))).toBe("CONFLICT");
    expect((await snapshot(t)).loans.find((l) => l._id === loanId)!.status).toBe("approved");
  });

  it("members are FORBIDDEN, outsiders NOT_FOUND, bad reason INVALID_INPUT", async () => {
    const t = makeT();
    const s = await seed(t);
    const loanId = await addLoan(t, s, { status: "approved", ...range(-5, -2) });
    await removeOwner(t, s);
    expect(await code(resolve(t, s, s.other, loanId))).toBe("FORBIDDEN");
    expect(await code(resolve(t, s, s.borrower, loanId))).toBe("FORBIDDEN");
    expect(await code(resolve(t, s, s.outsider, loanId))).toBe("NOT_FOUND");
    expect(
      await code(as(t, s.admin).mutation(api.admin.resolveOrphanedLoan, { tenantId: s.tenantId, loanId, reason: "  " })),
    ).toBe("INVALID_INPUT");
  });
});
