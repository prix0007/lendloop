import { describe, expect, it } from "vitest";
import { api } from "../../../convex/_generated/api";
import { asUser } from "../harness";
import { expectCode, join, makeT, mkTenant, mkUser } from "./helpers";

async function seed() {
  const t = makeT();
  const a = await mkTenant(t, "a");
  const b = await mkTenant(t, "b");
  const adminA = await mkUser(t, "adminA");
  const member = await mkUser(t, "member");
  const root = await mkUser(t, "root", true);
  await join(t, a, adminA.id, "admin");
  await join(t, a, member.id);
  await t.run(async (ctx) => {
    for (let i = 0; i < 5; i++) {
      await ctx.db.insert("auditLog", {
        tenantId: a,
        actorId: adminA.id,
        action: `a.${i}`,
        targetType: "tool",
        targetId: "x",
        metadata: { n: i },
        at: 100 + i,
      });
    }
    await ctx.db.insert("auditLog", { tenantId: b, action: "b.0", targetType: "tool", targetId: "y", at: 200 });
    await ctx.db.insert("auditLog", { action: "sys.0", targetType: "user", targetId: "z", at: 300 });
  });
  return { t, a, b, adminA, member, root };
}

const opts = (n: number, cursor: string | null = null) => ({ numItems: n, cursor });

describe("admin.auditLog", () => {
  it("tenant admin sees only their tenant, newest first, with actor first name", async () => {
    const { t, a, adminA } = await seed();
    const res = await asUser(t, adminA).query(api.admin.auditLog, { tenantId: a, paginationOpts: opts(10) });
    expect(res.page.map((r) => r.action)).toEqual(["a.4", "a.3", "a.2", "a.1", "a.0"]);
    expect(res.page[0].actorFirstName).toBe("adminA");
    expect(res.page.every((r) => r.tenantId === a)).toBe(true);
  });

  it("paginates", async () => {
    const { t, a, adminA } = await seed();
    const p1 = await asUser(t, adminA).query(api.admin.auditLog, { tenantId: a, paginationOpts: opts(2) });
    expect(p1.page).toHaveLength(2);
    expect(p1.isDone).toBe(false);
    const p2 = await asUser(t, adminA).query(api.admin.auditLog, {
      tenantId: a,
      paginationOpts: opts(2, p1.continueCursor),
    });
    expect(p2.page.map((r) => r.action)).toEqual(["a.2", "a.1"]);
  });

  it("tenant admin cannot read another tenant's log or the platform-wide log", async () => {
    const { t, b, adminA } = await seed();
    await expectCode(asUser(t, adminA).query(api.admin.auditLog, { tenantId: b, paginationOpts: opts(5) }), "NOT_FOUND");
    await expectCode(asUser(t, adminA).query(api.admin.auditLog, { paginationOpts: opts(5) }), "FORBIDDEN");
  });

  it("members get FORBIDDEN, anonymous UNAUTHENTICATED", async () => {
    const { t, a, member } = await seed();
    await expectCode(asUser(t, member).query(api.admin.auditLog, { tenantId: a, paginationOpts: opts(5) }), "FORBIDDEN");
    await expectCode(t.query(api.admin.auditLog, { tenantId: a, paginationOpts: opts(5) }), "UNAUTHENTICATED");
  });

  it("platform admin sees any tenant and the platform-wide log (system actor has null name)", async () => {
    const { t, b, root } = await seed();
    await asUser(t, root).mutation(api.platform.recordOversight, { tenantId: b });
    const bRows = await asUser(t, root).query(api.admin.auditLog, { tenantId: b, paginationOpts: opts(10) });
    expect(bRows.page.map((r) => r.action)).toEqual(["oversight.accessed", "b.0"]);
    const all = await asUser(t, root).query(api.admin.auditLog, { paginationOpts: opts(20) });
    expect(all.page).toHaveLength(8); // 7 seeded + the oversight.accessed row
    expect(all.page.find((r) => r.action === "sys.0")).toMatchObject({ actorFirstName: null, tenantId: null, metadata: null });
  });

  it("clamps client page size to 100 (tenant and platform-wide)", async () => {
    const { t, a, adminA, root } = await seed();
    await t.run(async (ctx) => {
      for (let i = 0; i < 110; i++) {
        await ctx.db.insert("auditLog", { tenantId: a, action: `bulk.${i}`, targetType: "tool", targetId: "x", at: 1000 + i });
      }
    });
    const tenantPage = await asUser(t, adminA).query(api.admin.auditLog, { tenantId: a, paginationOpts: opts(100000) });
    expect(tenantPage.page).toHaveLength(100);
    expect(tenantPage.isDone).toBe(false);
    const all = await asUser(t, root).query(api.admin.auditLog, { paginationOpts: opts(100000) });
    expect(all.page).toHaveLength(100);
    expect(all.isDone).toBe(false);
  });
});
