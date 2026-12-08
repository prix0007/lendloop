import { describe, expect, it } from "vitest";
import { api, internal } from "../../../convex/_generated/api";
import { asUser } from "../harness";
import { auditFor, expectCode, join, makeT, mkTenant, mkUser } from "./helpers";

describe("platform (role-management)", () => {
  it("non-platform-admins get FORBIDDEN on every platform operation; anonymous gets UNAUTHENTICATED", async () => {
    const t = makeT();
    const root = await mkUser(t, "root", true);
    const tenant = await mkTenant(t, "a");
    const tAdmin = await mkUser(t, "tadmin");
    await join(t, tenant, tAdmin.id, "admin");
    const c = asUser(t, tAdmin);
    await expectCode(c.query(api.platform.listTenants, {}), "FORBIDDEN");
    await expectCode(c.query(api.platform.searchUsers, { query: "r" }), "FORBIDDEN");
    await expectCode(c.mutation(api.platform.setPlatformAdmin, { userId: tAdmin.id, value: true }), "FORBIDDEN");
    await expectCode(c.mutation(api.platform.assignTenantAdmin, { tenantId: tenant, userId: root.id }), "FORBIDDEN");
    await expectCode(t.query(api.platform.listTenants, {}), "UNAUTHENTICATED");
    expect((await t.run((ctx) => ctx.db.get(tAdmin.id)))?.platformAdmin).toBe(false);
  });

  it("grant platform admin is audited; revoking the last platform admin is a CONFLICT", async () => {
    const t = makeT();
    const root = await mkUser(t, "root", true);
    const other = await mkUser(t, "other");
    await expectCode(
      asUser(t, root).mutation(api.platform.setPlatformAdmin, { userId: root.id, value: false }),
      "CONFLICT",
    );
    await asUser(t, root).mutation(api.platform.setPlatformAdmin, { userId: other.id, value: true });
    expect((await t.run((ctx) => ctx.db.get(other.id)))?.platformAdmin).toBe(true);
    // newly granted admin can use the platform page
    expect(await asUser(t, other).query(api.platform.listTenants, {})).toEqual([]);
    const granted = await auditFor(t, "platform_admin.granted");
    expect(granted).toHaveLength(1);
    expect(granted[0]).toMatchObject({ actorId: root.id, targetId: other.id });
    // now two admins: revoking one works
    await asUser(t, other).mutation(api.platform.setPlatformAdmin, { userId: root.id, value: false });
    expect(await auditFor(t, "platform_admin.revoked")).toHaveLength(1);
    // other is now the last one
    await expectCode(
      asUser(t, other).mutation(api.platform.setPlatformAdmin, { userId: other.id, value: false }),
      "CONFLICT",
    );
  });

  it("assignTenantAdmin creates or upgrades an active admin membership, audited", async () => {
    const t = makeT();
    const root = await mkUser(t, "root", true);
    const empty = await mkTenant(t, "empty");
    const target = await mkUser(t, "target");
    await asUser(t, root).mutation(api.platform.assignTenantAdmin, { tenantId: empty, userId: target.id });
    const m = await t.run((ctx) => ctx.db.query("memberships").collect());
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ role: "admin", status: "active", userId: target.id });
    // upgrade an existing pending member
    const t2 = await mkTenant(t, "t2");
    const pend = await mkUser(t, "pend");
    const mid = await join(t, t2, pend.id, "member", "pending");
    await asUser(t, root).mutation(api.platform.assignTenantAdmin, { tenantId: t2, userId: pend.id });
    expect(await t.run((ctx) => ctx.db.get(mid))).toMatchObject({ role: "admin", status: "active" });
    expect((await auditFor(t, "member.role_changed")).length).toBe(2);

  });

  it("listTenants reports active counts and admin first names; searchUsers is bounded prefix search", async () => {
    const t = makeT();
    const root = await mkUser(t, "root", true);
    const tenant = await mkTenant(t, "a");
    const adm = await mkUser(t, "alice");
    const mem = await mkUser(t, "bob");
    const pend = await mkUser(t, "carl");
    await join(t, tenant, adm.id, "admin");
    await join(t, tenant, mem.id);
    await join(t, tenant, pend.id, "member", "pending");
    const rows = await asUser(t, root).query(api.platform.listTenants, {});
    expect(rows).toEqual([
      { _id: tenant, slug: "a", name: "a", publicCatalog: false, activeMembers: 2, adminFirstNames: ["alice"] },
    ]);
    for (let i = 0; i < 25; i++) await mkUser(t, `zed${String(i).padStart(2, "0")}`);
    const hits = await asUser(t, root).query(api.platform.searchUsers, { query: "ZED" });
    expect(hits).toHaveLength(20);
    expect(hits[0]).toHaveProperty("email");
    expect(await asUser(t, root).query(api.platform.searchUsers, { query: "  " })).toEqual([]);
    await expectCode(
      asUser(t, root).query(api.platform.searchUsers, { query: "x".repeat(101) }),
      "INVALID_INPUT",
    );
  });

  it("recordOversight audits only platform admins who are not members", async () => {
    const t = makeT();
    const root = await mkUser(t, "root", true);
    const outsider = await mkUser(t, "outsider");
    const tenant = await mkTenant(t, "a");
    await asUser(t, root).mutation(api.platform.recordOversight, { tenantId: tenant });
    const rows = await auditFor(t, "oversight.accessed");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenantId: tenant, actorId: root.id });
    await expectCode(asUser(t, outsider).mutation(api.platform.recordOversight, { tenantId: tenant }), "FORBIDDEN");
    await join(t, tenant, root.id, "member");
    await asUser(t, root).mutation(api.platform.recordOversight, { tenantId: tenant });
    expect(await auditFor(t, "oversight.accessed")).toHaveLength(1);
  });

  it("bootstrap respects the allow-list and audits", async () => {
    const t = makeT();
    const u = await mkUser(t, "first");
    process.env.PLATFORM_ADMIN_EMAILS = "other@example.test, First@Example.test";
    await expectCode(t.mutation(internal.platform.bootstrap, { email: "nobody@example.test" }), "FORBIDDEN");
    expect((await t.run((ctx) => ctx.db.get(u.id)))?.platformAdmin).toBe(false);
    await expectCode(t.mutation(internal.platform.bootstrap, { email: "other@example.test" }), "NOT_FOUND");
    await t.mutation(internal.platform.bootstrap, { email: "FIRST@example.test" });
    expect((await t.run((ctx) => ctx.db.get(u.id)))?.platformAdmin).toBe(true);
    const a = await auditFor(t, "platform_admin.granted");
    expect(a).toHaveLength(1);
    expect(JSON.stringify(a[0])).not.toContain("example.test");
    process.env.PLATFORM_ADMIN_EMAILS = "";
    await expectCode(t.mutation(internal.platform.bootstrap, { email: "" }), "FORBIDDEN");
    delete process.env.PLATFORM_ADMIN_EMAILS;
  });
});
