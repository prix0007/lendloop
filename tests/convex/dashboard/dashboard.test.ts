/** Task 8.2: admin-dashboard spec scenarios, authorization, data minimisation, performance. */
import { describe, expect, it } from "vitest";
import { asUser, makeT } from "../harness";
import { triggers } from "../../../convex/lib/counters";
import { api } from "../../../convex/_generated/api";
import { readAppError } from "../../../convex/lib/errors";
import { addDays, todayUtc } from "../../../convex/lib/dates";
import { PLATFORM_MAX_USERS, PLATFORM_READ_BUDGET } from "../../../convex/dashboard";
import { DAY, mkEvent, mkLoan, mkMembership, mkOutbox, mkTenant, mkTool, mkUser, recount } from "./fixtures";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return readAppError(e)?.code ?? "OTHER";
  }
  return "NONE";
};

describe("dashboard.tenant", () => {
  it("shows exact figures (12 active, 2 pending, 30 listings, 3 overdue, 1 failed delivery)", async () => {
    const t = makeT();
    const admin = await mkUser(t, "admin");
    const tid = await mkTenant(t, "a");
    await mkMembership(t, tid, admin.id, "admin");
    const members = [];
    for (let i = 0; i < 11; i++) {
      const m = await mkUser(t, `m${i}`);
      members.push(m);
      await mkMembership(t, tid, m.id, "member");
    }
    for (let i = 0; i < 2; i++) await mkMembership(t, tid, (await mkUser(t, `p${i}`)).id, "member", "pending");
    await mkMembership(t, tid, (await mkUser(t, "gone")).id, "member", "removed");
    let firstTool;
    for (let i = 0; i < 30; i++) {
      const id = await mkTool(t, tid, members[0].id);
      firstTool ??= id;
    }
    await mkTool(t, tid, members[0].id, false);
    const today = todayUtc();
    const past = addDays(today, -10);
    const overdueIds = [];
    for (let i = 0; i < 3; i++)
      overdueIds.push(await mkLoan(t, tid, firstTool!, members[0].id, members[1].id, { status: "approved", startDate: past, endDate: addDays(today, -2) }));
    // approved, not overdue, on loan now
    await mkLoan(t, tid, firstTool!, members[0].id, members[1].id, { status: "approved", startDate: past, endDate: addDays(today, 5) });
    // approved, in the future: not on loan
    await mkLoan(t, tid, firstTool!, members[0].id, members[1].id, { status: "approved", startDate: addDays(today, 3), endDate: addDays(today, 6) });
    // returned (returnedAt set) is never overdue
    await mkLoan(t, tid, firstTool!, members[0].id, members[1].id, { status: "returned", startDate: past, endDate: addDays(today, -2), returnedAt: Date.now() });
    await mkLoan(t, tid, firstTool!, members[0].id, members[1].id, { status: "pending" });
    await mkLoan(t, tid, firstTool!, members[0].id, members[1].id, { status: "declined", createdAt: Date.now() - 20 * DAY });
    await mkOutbox(t, tid, overdueIds[0], 1, "failed");
    await mkOutbox(t, tid, overdueIds[0], 2, "delivered");
    await mkEvent(t, tid, "reminder", "reminder:a:1");
    await mkEvent(t, tid, "reminder", "reminder:a:2", "failed");
    await mkEvent(t, tid, "reminder", "reminder:a:old", "sent", Date.now() - 30 * DAY);
    await mkEvent(t, tid, "workflow_error", "err:1");
    await mkEvent(t, tid, "notification", "notify:1");

    const d = await asUser(t, admin).query(api.dashboard.tenant, { tenantId: tid });
    expect(d.activeMembers).toBe(12);
    expect(d.pendingMembers).toBe(2);
    expect(d.activeListings).toBe(30);
    expect(d.overdue).toBe(3);
    expect(d.onLoan).toBe(4);
    expect(d.failedDeliveries).toBe(1);
    expect(d.loans).toEqual({ pending: 1, approved: 5, returned: 1, declined: 1, cancelled: 0 });
    expect(d.requestsLast7d).toBe(7); // all but the 20-day-old declined one
    expect(d.remindersLast7d).toBe(1); // sent, in window
    expect(d.workflowErrorsLast7d).toBe(1);
    expect(d.lastReminderRunAt).not.toBeNull();
    const full = await recount(t, tid);
    expect(d.loans).toEqual(full.loans);
  });

  it("lastReminderRunAt is null with no reminders", async () => {
    const t = makeT();
    const admin = await mkUser(t, "admin");
    const tid = await mkTenant(t, "a");
    await mkMembership(t, tid, admin.id, "admin");
    const d = await asUser(t, admin).query(api.dashboard.tenant, { tenantId: tid });
    expect(d.lastReminderRunAt).toBeNull();
    expect(d.overdue).toBe(0);
  });

  it("FORBIDDEN for a member; NOT_FOUND for a foreign admin; UNAUTHENTICATED anonymous", async () => {
    const t = makeT();
    const member = await mkUser(t, "member");
    const otherAdmin = await mkUser(t, "oadmin");
    const a = await mkTenant(t, "a");
    const b = await mkTenant(t, "b");
    await mkMembership(t, a, member.id, "member");
    await mkMembership(t, b, otherAdmin.id, "admin");
    expect(await code(asUser(t, member).query(api.dashboard.tenant, { tenantId: a }))).toBe("FORBIDDEN");
    expect(await code(asUser(t, otherAdmin).query(api.dashboard.tenant, { tenantId: a }))).toBe("NOT_FOUND");
    expect(await code(t.query(api.dashboard.tenant, { tenantId: a }))).toBe("UNAUTHENTICATED");
  });

  it("does not count other tenants' data", async () => {
    const t = makeT();
    const admin = await mkUser(t, "admin");
    const a = await mkTenant(t, "a");
    const b = await mkTenant(t, "b");
    await mkMembership(t, a, admin.id, "admin");
    const tool = await mkTool(t, b, admin.id);
    await mkLoan(t, b, tool, admin.id, admin.id, { status: "approved", endDate: "2020-01-02" });
    const d = await asUser(t, admin).query(api.dashboard.tenant, { tenantId: a });
    expect(d.overdue).toBe(0);
    expect(d.activeListings).toBe(0);
    expect(d.loans.approved).toBe(0);
  });

  it("returns only counts and timestamps (no email / message content)", async () => {
    const t = makeT();
    const admin = await mkUser(t, "admin");
    const tid = await mkTenant(t, "a");
    await mkMembership(t, tid, admin.id, "admin");
    const d = await asUser(t, admin).query(api.dashboard.tenant, { tenantId: tid });
    expect(JSON.stringify(d)).not.toContain("@");
    for (const [k, val] of Object.entries(d)) {
      if (k === "loans") expect(Object.values(val as object).every((x) => typeof x === "number")).toBe(true);
      else expect(val === null || typeof val === "number").toBe(true);
    }
  });
});

describe("overdue boundary (by_tenant_status_endDate)", () => {
  it("endDate == today is not overdue; yesterday is; returned-at rows are ignored; listLoans agrees", async () => {
    const t = makeT();
    const admin = await mkUser(t, "admin");
    const tid = await mkTenant(t, "edge");
    await mkMembership(t, tid, admin.id, "admin");
    const tool = await mkTool(t, tid, admin.id);
    const today = todayUtc();
    const past = addDays(today, -10);
    await mkLoan(t, tid, tool, admin.id, admin.id, { status: "approved", startDate: past, endDate: today });
    await mkLoan(t, tid, tool, admin.id, admin.id, { status: "approved", startDate: past, endDate: addDays(today, -1) });
    await mkLoan(t, tid, tool, admin.id, admin.id, { status: "approved", startDate: past, endDate: addDays(today, -1), returnedAt: Date.now() });
    const d = await asUser(t, admin).query(api.dashboard.tenant, { tenantId: tid });
    expect(d.overdue).toBe(1);
    expect(d.onLoan).toBe(2);
    const list = await asUser(t, admin).query(api.admin.listLoans, {
      tenantId: tid,
      overdueOnly: true,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(list.page).toHaveLength(1);
    expect(list.page[0].endDate).toBe(addDays(today, -1));
  });
});

describe("dashboard.platform", () => {
  it("user count is exact below the bound and flagged saturated above it; read budget stays under 20k", async () => {
    expect(PLATFORM_READ_BUDGET).toBeLessThanOrEqual(20_000);
    const t = makeT();
    const root = await mkUser(t, "root", true);
    const a = await mkTenant(t, "a");
    await mkMembership(t, a, root.id, "member");
    await t.run(async (raw) => {
      const db = triggers.wrapDB(raw).db;
      for (let i = 0; i < PLATFORM_MAX_USERS + 5; i++) {
        await db.insert("users", { clerkId: `bulk_${i}`, email: `b${i}@example.test`, firstName: "b", platformAdmin: false, createdAt: Date.now() });
      }
    });
    const d = await asUser(t, root).query(api.dashboard.platform, {});
    expect(d.usersSaturated).toBe(true);
    expect(d.users).toBe(PLATFORM_MAX_USERS);
    expect(d.tenantsSaturated).toBe(false);
  }, 60_000);

  it("returns with several tenants seeded past the per-tenant caps", async () => {
    const t = makeT();
    const root = await mkUser(t, "root", true);
    const u = await mkUser(t, "u");
    for (let k = 0; k < 3; k++) {
      const tid = await mkTenant(t, `cap${k}`);
      await mkMembership(t, tid, u.id, "member");
      const tool = await mkTool(t, tid, u.id);
      for (let i = 0; i < 40; i++) await mkLoan(t, tid, tool, u.id, u.id, { status: "approved", endDate: "2020-01-02" });
    }
    const d = await asUser(t, root).query(api.dashboard.platform, {});
    expect(d.tenants).toBe(3);
    // Per-tenant figures saturate at the cap instead of scanning everything.
    expect(d.perTenant.every((r) => r.overdue <= 25)).toBe(true);
    expect(d.totals.loans.approved).toBe(120);
  });


  it("totals across tenants and lists per-tenant rows (A: 2 overdue, B: 5 overdue)", async () => {
    const t = makeT();
    const root = await mkUser(t, "root", true);
    const u = await mkUser(t, "u");
    const a = await mkTenant(t, "a");
    const b = await mkTenant(t, "b");
    await mkMembership(t, a, u.id, "member");
    await mkMembership(t, b, u.id, "member");
    const ta = await mkTool(t, a, u.id);
    const tb = await mkTool(t, b, u.id);
    for (let i = 0; i < 2; i++) await mkLoan(t, a, ta, u.id, u.id, { status: "approved", endDate: "2020-01-02" });
    for (let i = 0; i < 5; i++) await mkLoan(t, b, tb, u.id, u.id, { status: "approved", endDate: "2020-01-02" });
    await mkEvent(t, undefined, "workflow_error", "err:platform");
    await mkEvent(t, b, "workflow_error", "err:b");
    await mkEvent(t, a, "reminder", "reminder:1");
    const d = await asUser(t, root).query(api.dashboard.platform, {});
    expect(d.tenants).toBe(2);
    expect(d.users).toBe(2);
    expect(d.totals.overdue).toBe(7);
    expect(d.totals.activeListings).toBe(2);
    expect(d.totals.activeMembers).toBe(2);
    expect(d.totals.loans.approved).toBe(7);
    expect(d.totals.workflowErrorsLast7d).toBe(2);
    expect(d.totals.remindersLast7d).toBe(1);
    expect(d.totals.lastReminderRunAt).not.toBeNull();
    const rows = Object.fromEntries(d.perTenant.map((r) => [r.slug, r]));
    expect(rows.a.overdue).toBe(2);
    expect(rows.b.overdue).toBe(5);
    expect(rows.b.workflowErrorsLast7d).toBe(1);
    expect(d.perTenant[0].slug).toBe("b"); // sorted by overdue desc
    expect(JSON.stringify(d)).not.toContain("@");
    expect(Object.keys(d.perTenant[0]).sort()).toEqual(["activeMembers", "failedDeliveries", "name", "overdue", "slug", "tenantId", "workflowErrorsLast7d"]);
  });

  it("FORBIDDEN for non platform admins (even tenant admins), UNAUTHENTICATED anonymous", async () => {
    const t = makeT();
    const admin = await mkUser(t, "admin");
    const tid = await mkTenant(t, "a");
    await mkMembership(t, tid, admin.id, "admin");
    expect(await code(asUser(t, admin).query(api.dashboard.platform, {}))).toBe("FORBIDDEN");
    expect(await code(t.query(api.dashboard.platform, {}))).toBe("UNAUTHENTICATED");
  });
});

describe("dashboard performance", () => {
  it("serves a tenant with 10,000 loans in under 1s and matches a full recount", async () => {
    const t = makeT();
    const admin = await mkUser(t, "admin");
    const tid = await mkTenant(t, "big");
    await mkMembership(t, tid, admin.id, "admin");
    const tool = await mkTool(t, tid, admin.id);
    const today = todayUtc();
    const statuses = ["pending", "returned", "declined", "cancelled", "returned", "approved"] as const;
    const BATCH = 500;
    for (let b = 0; b < 10_000 / BATCH; b++) {
      await t.run(async (raw) => {
        const db = triggers.wrapDB(raw).db;
        for (let i = 0; i < BATCH; i++) {
          const status = statuses[(b * BATCH + i) % statuses.length];
          await db.insert("loans", {
            tenantId: tid,
            toolId: tool,
            ownerId: admin.id,
            borrowerId: admin.id,
            startDate: addDays(today, -30),
            endDate: addDays(today, i % 2 ? -3 : 3),
            status,
            createdAt: Date.now() - (i % 20) * DAY,
          });
        }
      });
    }
    const full = await recount(t, tid);
    const started = performance.now();
    const d = await asUser(t, admin).query(api.dashboard.tenant, { tenantId: tid });
    const elapsed = performance.now() - started;
    expect(d.loans).toEqual(full.loans);
    expect(Object.values(d.loans).reduce((a, b) => a + b, 0)).toBe(10_000);
    expect(d.overdue).toBeGreaterThan(0);
    // convex-test runs in-process on an in-memory store; the figure is indicative, not a production latency.
    expect(elapsed).toBeLessThan(1000);
  }, 300_000);
});
