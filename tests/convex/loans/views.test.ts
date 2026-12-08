/** listMyRequests, listIncoming, activity, listOverdueInternal, admin.listLoans. */
import { describe, expect, it } from "vitest";
import { makeT } from "../harness";
import { api, internal } from "../../../convex/_generated/api";
import { keys } from "../../../convex/lib/contracts";
import { addLoan, as, code, day, seed } from "./fixtures";

describe("listMyRequests / listIncoming", () => {
  it("borrower sees only own loans, newest first, with first names only", async () => {
    const t = makeT();
    const s = await seed(t);
    const first = await addLoan(t, s);
    const second = await addLoan(t, s, { startDate: day(5), endDate: day(6) });
    await addLoan(t, s, { borrower: s.other });
    const rows = await as(t, s.borrower).query(api.loans.listMyRequests, { tenantId: s.tenantId });
    expect(rows.map((r) => r._id)).toEqual([second, first]);
    expect(rows[0]).toMatchObject({ toolName: "Drill", ownerFirstName: "Owner", borrowerFirstName: "Borrower", overdue: false });
    expect(JSON.stringify(rows)).not.toContain("@");
  });

  it("is tenant scoped and requires membership", async () => {
    const t = makeT();
    const s = await seed(t);
    await addLoan(t, s);
    await addLoan(t, s, { tenantId: s.otherTenantId, toolId: s.foreignToolId });
    expect(await as(t, s.borrower).query(api.loans.listMyRequests, { tenantId: s.tenantId })).toHaveLength(1);
    expect(await code(as(t, s.outsider).query(api.loans.listMyRequests, { tenantId: s.tenantId }))).toBe("NOT_FOUND");
    expect(await code(t.query(api.loans.listMyRequests, { tenantId: s.tenantId }))).toBe("UNAUTHENTICATED");
  });

  it("owner sees incoming grouped pending / approved / closed; others see none", async () => {
    const t = makeT();
    const s = await seed(t);
    await addLoan(t, s);
    await addLoan(t, s, { status: "approved", startDate: day(10), endDate: day(11) });
    await addLoan(t, s, { status: "declined" });
    await addLoan(t, s, { status: "cancelled" });
    await addLoan(t, s, { status: "returned", returnedAt: 1 });
    const inc = await as(t, s.owner).query(api.loans.listIncoming, { tenantId: s.tenantId });
    expect([inc.pending.length, inc.approved.length, inc.closed.length]).toEqual([1, 1, 3]);
    const none = await as(t, s.other).query(api.loans.listIncoming, { tenantId: s.tenantId });
    expect([none.pending.length, none.approved.length, none.closed.length]).toEqual([0, 0, 0]);
  });

  it("flags overdue and exposes conversation + lastActivity", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await addLoan(t, s, { status: "approved", startDate: day(-10), endDate: day(-2) });
    await t.run(async (ctx) => {
      const convId = await ctx.db.insert("conversations", { tenantId: s.tenantId, kind: "loan", loanId: id, lastMessageAt: 1, readOnly: false, createdAt: 1 });
      void convId;
      await ctx.db.insert("automationEvents", { tenantId: s.tenantId, idempotencyKey: "notify:e1", loanId: id, kind: "notification", status: "sent", channel: "mock", createdAt: 1, updatedAt: 1 });
    });
    const [row] = await as(t, s.borrower).query(api.loans.listMyRequests, { tenantId: s.tenantId });
    expect(row!.overdue).toBe(true);
    expect(row!.conversationId).not.toBeNull();
    expect(row!.lastActivity).toMatchObject({ kind: "notification", status: "sent", channel: "mock" });
  });
});

describe("activity", () => {
  it("participants and admins see it, newest first, max 20; others NOT_FOUND", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await addLoan(t, s);
    await t.run(async (ctx) => {
      for (let i = 0; i < 25; i++) {
        await ctx.db.insert("automationEvents", {
          tenantId: s.tenantId, idempotencyKey: `notify:${i}`, loanId: id, kind: "notification",
          status: "sent", createdAt: 1000 + i, updatedAt: 1000 + i,
        });
      }
    });
    const q = { tenantId: s.tenantId, loanId: id };
    for (const u of [s.owner, s.borrower, s.admin, s.platform]) {
      const items = await as(t, u).query(api.loans.activity, q);
      expect(items).toHaveLength(20);
      expect(items[0]!.at).toBe(1024);
    }
    expect(await code(as(t, s.other).query(api.loans.activity, q))).toBe("NOT_FOUND");
    expect(await code(as(t, s.outsider).query(api.loans.activity, q))).toBe("NOT_FOUND");
  });
});

describe("listOverdueInternal", () => {
  const today = day(0);
  it("lists approved unreturned loans ended before today with daysOverdue", async () => {
    const t = makeT();
    const s = await seed(t);
    const late = await addLoan(t, s, { status: "approved", startDate: day(-10), endDate: day(-3) });
    const rows = await t.query(internal.loans.listOverdueInternal, { today, limit: 200 });
    expect(rows).toEqual([
      { loanId: late, toolName: "Drill", neighbourhoodName: "Alpha", endDate: day(-3), daysOverdue: 3,
        borrower: { email: s.borrower.email, firstName: "Borrower" } },
    ]);
  });

  it("excludes returned, ends-today, pending and not-yet-due loans; includes ended yesterday", async () => {
    const t = makeT();
    const s = await seed(t);
    await addLoan(t, s, { status: "returned", returnedAt: 1, startDate: day(-14), endDate: day(-7) });
    await addLoan(t, s, { status: "approved", startDate: day(-2), endDate: day(0) });
    await addLoan(t, s, { status: "pending", startDate: day(-5), endDate: day(-4) });
    await addLoan(t, s, { status: "approved", startDate: day(2), endDate: day(3) });
    const yesterday = await addLoan(t, s, { status: "approved", startDate: day(-3), endDate: day(-1) });
    const rows = await t.query(internal.loans.listOverdueInternal, { today, limit: 200 });
    expect(rows.map((r) => r.loanId)).toEqual([yesterday]);
    expect(rows[0]!.daysOverdue).toBe(1);
  });

  it("is cross-tenant, honours limit, caps at 200", async () => {
    const t = makeT();
    const s = await seed(t);
    await addLoan(t, s, { status: "approved", startDate: day(-9), endDate: day(-5) });
    await addLoan(t, s, { status: "approved", startDate: day(-9), endDate: day(-4), tenantId: s.otherTenantId, toolId: s.foreignToolId });
    expect(await t.query(internal.loans.listOverdueInternal, { today, limit: 200 })).toHaveLength(2);
    expect(await t.query(internal.loans.listOverdueInternal, { today, limit: 1 })).toHaveLength(1);
    expect(await code(t.query(internal.loans.listOverdueInternal, { today: "nope", limit: 5 }))).toBe("INVALID_INPUT");
  });

  it("sent reminder today excludes; failed or yesterday's stays; next day included again", async () => {
    const t = makeT();
    const s = await seed(t);
    const sent = await addLoan(t, s, { status: "approved", startDate: day(-9), endDate: day(-5) });
    const failed = await addLoan(t, s, { status: "approved", startDate: day(-9), endDate: day(-5), borrower: s.other });
    await t.run(async (ctx) => {
      const base = { tenantId: s.tenantId, kind: "reminder" as const, channel: "mock" as const, createdAt: 1, updatedAt: 1 };
      await ctx.db.insert("automationEvents", { ...base, idempotencyKey: keys.reminder(sent, today), loanId: sent, status: "sent" });
      await ctx.db.insert("automationEvents", { ...base, idempotencyKey: keys.reminder(failed, today), loanId: failed, status: "failed" });
    });
    const rows = await t.query(internal.loans.listOverdueInternal, { today, limit: 200 });
    expect(rows.map((r) => r.loanId)).toEqual([failed]);
    const tomorrow = await t.query(internal.loans.listOverdueInternal, { today: day(1), limit: 200 });
    expect(tomorrow.map((r) => r.loanId).sort()).toEqual([sent, failed].sort());
  });
});

describe("admin.listLoans", () => {
  it("tenant admin and platform admin list newest first; members are FORBIDDEN, outsiders NOT_FOUND", async () => {
    const t = makeT();
    const s = await seed(t);
    const a = await addLoan(t, s);
    const b = await addLoan(t, s, { status: "approved", startDate: day(-9), endDate: day(-5) });
    await addLoan(t, s, { tenantId: s.otherTenantId, toolId: s.foreignToolId });
    const q = { tenantId: s.tenantId, paginationOpts: { numItems: 10, cursor: null } };
    for (const u of [s.admin, s.platform]) {
      const res = await as(t, u).query(api.admin.listLoans, q);
      expect(res.page.map((r) => r._id)).toEqual([b, a]);
      expect(JSON.stringify(res.page)).not.toContain("@");
    }
    expect(await code(as(t, s.owner).query(api.admin.listLoans, q))).toBe("FORBIDDEN");
    expect(await code(as(t, s.outsider).query(api.admin.listLoans, q))).toBe("NOT_FOUND");
    expect(await code(t.query(api.admin.listLoans, q))).toBe("UNAUTHENTICATED");
  });

  it("filters by status with overdue flagged, and by overdueOnly; paginates", async () => {
    const t = makeT();
    const s = await seed(t);
    const late = await addLoan(t, s, { status: "approved", startDate: day(-9), endDate: day(-5) });
    const fine = await addLoan(t, s, { status: "approved", startDate: day(1), endDate: day(2), borrower: s.other });
    await addLoan(t, s);
    const adm = as(t, s.admin);
    const base = { tenantId: s.tenantId, paginationOpts: { numItems: 10, cursor: null } };
    const approved = await adm.query(api.admin.listLoans, { ...base, status: "approved" });
    expect(approved.page.map((r) => [r._id, r.overdue])).toEqual([[fine, false], [late, true]]);
    const overdue = await adm.query(api.admin.listLoans, { ...base, overdueOnly: true });
    expect(overdue.page.map((r) => r._id)).toEqual([late]);
    expect((await adm.query(api.admin.listLoans, { ...base, overdueOnly: true, status: "pending" })).page).toEqual([]);
    const p1 = await adm.query(api.admin.listLoans, { tenantId: s.tenantId, paginationOpts: { numItems: 2, cursor: null } });
    expect(p1.page).toHaveLength(2);
    expect(p1.isDone).toBe(false);
    const p2 = await adm.query(api.admin.listLoans, { tenantId: s.tenantId, paginationOpts: { numItems: 2, cursor: p1.continueCursor } });
    expect(p2.page).toHaveLength(1);
  });
});
