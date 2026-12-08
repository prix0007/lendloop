import { describe, expect, it } from "vitest";
import { makeT, asUser, type T } from "../harness";
import type { Id } from "../../../convex/_generated/dataModel";
import { api } from "../../../convex/_generated/api";
import { readAppError } from "../../../convex/lib/errors";
import { triggers } from "../../../convex/lib/counters";
import { todayUtc, addDays } from "../../../convex/lib/dates";

type U = { id: Id<"users">; clerkId: string; email: string; firstName: string };

async function expectCode(p: Promise<unknown>, code: string) {
  let err: unknown;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  expect(err, `expected ${code}`).toBeDefined();
  expect(readAppError(err)?.code).toBe(code);
}

async function mkUser(t: T, name: string, platformAdmin = false): Promise<U> {
  const clerkId = `clerk_${name}`;
  const email = `${name}@example.test`;
  const id = await t.run((ctx) =>
    ctx.db.insert("users", { clerkId, email, firstName: name, platformAdmin, createdAt: 1 }),
  );
  return { id, clerkId, email, firstName: name };
}
const mkTenant = (t: T, slug: string, publicCatalog = true) =>
  t.run((ctx) => ctx.db.insert("tenants", { slug, name: `Name ${slug}`, publicCatalog, createdAt: 1 }));
const join = (
  t: T,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
  role: "admin" | "member" = "member",
  status: "active" | "pending" | "removed" = "active",
) =>
  t.run((ctx) => ctx.db.insert("memberships", { tenantId, userId, role, trustedLender: false, status, joinedAt: 1 }));
const mkTool = (
  t: T,
  tenantId: Id<"tenants">,
  ownerId: Id<"users">,
  name: string,
  extra: { isActive?: boolean; deletedAt?: number } = {},
) =>
  t.run((ctx) =>
    ctx.db.insert("tools", {
      tenantId,
      ownerId,
      name,
      category: "garden",
      condition: "good",
      description: "secret description",
      isActive: extra.isActive ?? true,
      ...(extra.deletedAt !== undefined ? { deletedAt: extra.deletedAt } : {}),
      createdAt: 1,
      updatedAt: 1,
    }),
  );
const mkLoan = (
  t: T,
  tenantId: Id<"tenants">,
  toolId: Id<"tools">,
  ownerId: Id<"users">,
  borrowerId: Id<"users">,
  startDate: string,
  endDate: string,
  extra: { returnedAt?: number } = {},
) =>
  t.run((ctx) =>
    ctx.db.insert("loans", {
      tenantId,
      toolId,
      ownerId,
      borrowerId,
      startDate,
      endDate,
      status: "approved",
      createdAt: 1,
      ...extra,
    }),
  );

describe("neighbourhoods", () => {
  it("platform admin creates a neighbourhood with channel and audit", async () => {
    const t = makeT();
    const pa = await mkUser(t, "pa", true);
    const id = await asUser(t, pa).mutation(api.tenants.create, { slug: "oak-street", name: "  Oak Street " });
    const { tenant, channels, audit } = await t.run(async (ctx) => ({
      tenant: await ctx.db.get(id),
      channels: await ctx.db
        .query("conversations")
        .withIndex("by_tenant_kind", (q) => q.eq("tenantId", id).eq("kind", "channel"))
        .collect(),
      audit: await ctx.db
        .query("auditLog")
        .withIndex("by_tenant_at", (q) => q.eq("tenantId", id))
        .collect(),
    }));
    expect(tenant).toMatchObject({ slug: "oak-street", name: "Oak Street", publicCatalog: true });
    expect(channels).toHaveLength(1);
    expect(audit.some((a) => a.action === "tenant.created" && a.actorId === pa.id)).toBe(true);
  });

  it("duplicate slug is CONFLICT", async () => {
    const t = makeT();
    const pa = await mkUser(t, "pa", true);
    await mkTenant(t, "oak-street");
    await expectCode(asUser(t, pa).mutation(api.tenants.create, { slug: "oak-street", name: "X" }), "CONFLICT");
  });

  it("non platform admin cannot create/rename/toggle (FORBIDDEN); anonymous is UNAUTHENTICATED", async () => {
    const t = makeT();
    const u = await mkUser(t, "u");
    const tid = await mkTenant(t, "oak-street");
    await join(t, tid, u.id, "admin");
    await expectCode(asUser(t, u).mutation(api.tenants.create, { slug: "abc", name: "X" }), "FORBIDDEN");
    await expectCode(asUser(t, u).mutation(api.tenants.rename, { tenantId: tid, name: "Y" }), "FORBIDDEN");
    await expectCode(
      asUser(t, u).mutation(api.tenants.setPublicCatalog, { tenantId: tid, publicCatalog: false }),
      "FORBIDDEN",
    );
    await expectCode(t.mutation(api.tenants.create, { slug: "abc", name: "X" }), "UNAUTHENTICATED");
  });

  it("validates slug and name", async () => {
    const t = makeT();
    const pa = await mkUser(t, "pa", true);
    const as = asUser(t, pa);
    for (const slug of ["ab", "Upper", "-bad", "bad-", "has space", "a".repeat(41)]) {
      await expectCode(as.mutation(api.tenants.create, { slug, name: "X" }), "INVALID_INPUT");
    }
    await expectCode(as.mutation(api.tenants.create, { slug: "good-slug", name: "   " }), "INVALID_INPUT");
    await expectCode(as.mutation(api.tenants.create, { slug: "good-slug", name: "n".repeat(81) }), "INVALID_INPUT");
  });

  it("rename and setPublicCatalog work, audit, and NOT_FOUND for unknown tenant", async () => {
    const t = makeT();
    const pa = await mkUser(t, "pa", true);
    const tid = await mkTenant(t, "oak-street");
    const as = asUser(t, pa);
    await as.mutation(api.tenants.rename, { tenantId: tid, name: "New Name" });
    await as.mutation(api.tenants.setPublicCatalog, { tenantId: tid, publicCatalog: false });
    const { tenant, audit } = await t.run(async (ctx) => ({
      tenant: await ctx.db.get(tid),
      audit: await ctx.db
        .query("auditLog")
        .withIndex("by_tenant_at", (q) => q.eq("tenantId", tid))
        .collect(),
    }));
    expect(tenant).toMatchObject({ name: "New Name", publicCatalog: false });
    expect(audit.map((a) => a.action).sort()).toEqual(["tenant.public_catalog_changed", "tenant.renamed"]);
    await expectCode(as.mutation(api.tenants.rename, { tenantId: tid, name: "" }), "INVALID_INPUT");
    const gone = await mkTenant(t, "gone-one");
    await t.run((ctx) => ctx.db.delete(gone));
    await expectCode(as.mutation(api.tenants.rename, { tenantId: gone, name: "x" }), "NOT_FOUND");
  });

  it("user in two neighbourhoods sees both; pending shown, removed hidden", async () => {
    const t = makeT();
    const u = await mkUser(t, "u");
    const a = await mkTenant(t, "aaa");
    const b = await mkTenant(t, "bbb");
    const c = await mkTenant(t, "ccc");
    const d = await mkTenant(t, "ddd");
    await join(t, a, u.id);
    await join(t, b, u.id, "admin");
    await join(t, c, u.id, "member", "pending");
    await join(t, d, u.id, "member", "removed");
    const rows = await asUser(t, u).query(api.tenants.myMemberships, {});
    expect(rows.map((r) => [r.slug, r.status, r.role])).toEqual([
      ["aaa", "active", "member"],
      ["bbb", "active", "admin"],
      ["ccc", "pending", "member"],
    ]);
    await expectCode(t.query(api.tenants.myMemberships, {}), "UNAUTHENTICATED");
  });

  it("setActiveTenant records the switch and requires active membership", async () => {
    const t = makeT();
    const u = await mkUser(t, "u");
    const pa = await mkUser(t, "pa", true);
    const a = await mkTenant(t, "aaa");
    const b = await mkTenant(t, "bbb");
    const c = await mkTenant(t, "ccc");
    await join(t, a, u.id);
    await join(t, b, u.id);
    await join(t, c, u.id, "member", "pending");
    const as = asUser(t, u);
    await as.mutation(api.tenants.setActiveTenant, { tenantId: b });
    expect((await t.run((ctx) => ctx.db.get(u.id)))?.lastTenantId).toBe(b);
    await expectCode(as.mutation(api.tenants.setActiveTenant, { tenantId: c }), "NOT_FOUND");
    const other = await mkTenant(t, "zzz");
    await expectCode(as.mutation(api.tenants.setActiveTenant, { tenantId: other }), "NOT_FOUND");
    // platform admin without membership: oversight only, nothing to switch into
    await asUser(t, pa).mutation(api.platform.recordOversight, { tenantId: a });
    await expectCode(asUser(t, pa).mutation(api.tenants.setActiveTenant, { tenantId: a }), "NOT_FOUND");
  });

  it("bySlug: members and platform admins only, null otherwise", async () => {
    const t = makeT();
    const m = await mkUser(t, "m");
    const adm = await mkUser(t, "adm");
    const pend = await mkUser(t, "pend");
    const outsider = await mkUser(t, "out");
    const pa = await mkUser(t, "pa", true);
    const a = await mkTenant(t, "aaa");
    await join(t, a, m.id);
    await join(t, a, adm.id, "admin");
    await join(t, a, pend.id, "member", "pending");
    const ctxOf = (u: U) => asUser(t, u).query(api.tenants.bySlug, { slug: "aaa" });
    expect(await ctxOf(m)).toMatchObject({ _id: a, viewerRole: "member", oversight: false });
    expect(await ctxOf(adm)).toMatchObject({ viewerRole: "admin", oversight: false });
    expect(await ctxOf(pa)).toMatchObject({ viewerRole: null, oversight: true });
    expect(await ctxOf(pend)).toBeNull();
    expect(await ctxOf(outsider)).toBeNull();
    expect(await asUser(t, m).query(api.tenants.bySlug, { slug: "nope" })).toBeNull();
    expect(await asUser(t, m).query(api.tenants.bySlug, { slug: "BAD SLUG" })).toBeNull();
    expect(await t.query(api.tenants.bySlug, { slug: "aaa" })).toBeNull();
  });
});

describe("public catalog", () => {
  it("excludes private neighbourhoods and returns exactly {name, category}", async () => {
    const t = makeT();
    const o = await mkUser(t, "o");
    const a = await mkTenant(t, "aaa", true);
    const b = await mkTenant(t, "bbb", false);
    await mkTool(t, a, o.id, "Rake");
    await mkTool(t, b, o.id, "Hidden Saw");
    const list = await t.query(api.tenants.listPublicTools, {});
    expect(list).toEqual([{ name: "Rake", category: "garden" }]);
    for (const item of list) expect(Object.keys(item).sort()).toEqual(["category", "name"]);
  });

  it("hides on-loan, deleted, removed and inactive tools; keeps future/returned loans visible", async () => {
    const t = makeT();
    const o = await mkUser(t, "o");
    const bor = await mkUser(t, "bor");
    const a = await mkTenant(t, "aaa");
    const today = todayUtc();
    await mkTool(t, a, o.id, "Free");
    const onLoan = await mkTool(t, a, o.id, "OnLoan");
    await mkLoan(t, a, onLoan, o.id, bor.id, today, addDays(today, 3));
    const started = await mkTool(t, a, o.id, "Started");
    await mkLoan(t, a, started, o.id, bor.id, addDays(today, -5), addDays(today, -1));
    const future = await mkTool(t, a, o.id, "Future");
    await mkLoan(t, a, future, o.id, bor.id, addDays(today, 2), addDays(today, 4));
    const returned = await mkTool(t, a, o.id, "Returned");
    await mkLoan(t, a, returned, o.id, bor.id, addDays(today, -5), addDays(today, 1), { returnedAt: 5 });
    await mkTool(t, a, o.id, "Deleted", { isActive: false, deletedAt: 5 });
    await mkTool(t, a, o.id, "SoftDeletedActive", { deletedAt: 5 });
    await mkTool(t, a, o.id, "Inactive", { isActive: false });
    const names = (await t.query(api.tenants.listPublicTools, {})).map((x) => x.name).sort();
    expect(names).toEqual(["Free", "Future", "Returned"]);
  });

  it("is bounded to 200", async () => {
    const t = makeT();
    const o = await mkUser(t, "o");
    const a = await mkTenant(t, "aaa");
    await t.run(async (ctx) => {
      for (let i = 0; i < 230; i++) {
        await ctx.db.insert("tools", {
          tenantId: a,
          ownerId: o.id,
          name: `T${i}`,
          category: "other",
          condition: "good",
          description: "d",
          isActive: true,
          createdAt: 1,
          updatedAt: 1,
        });
      }
    });
    expect(await t.query(api.tenants.listPublicTools, {})).toHaveLength(200);
    const page = await t.query(api.tenants.publicCatalog, { slug: "aaa" });
    expect(page?.tools).toHaveLength(200);
  });

  it("publicCatalog page: private and unknown slug are indistinguishable (null)", async () => {
    const t = makeT();
    const o = await mkUser(t, "o");
    const a = await mkTenant(t, "aaa", true);
    const b = await mkTenant(t, "bbb", false);
    await mkTool(t, a, o.id, "Rake");
    await mkTool(t, b, o.id, "Saw");
    expect(await t.query(api.tenants.publicCatalog, { slug: "aaa" })).toEqual({
      name: "Name aaa",
      tools: [{ name: "Rake", category: "garden" }],
    });
    expect(await t.query(api.tenants.publicCatalog, { slug: "bbb" })).toBeNull();
    expect(await t.query(api.tenants.publicCatalog, { slug: "unknown" })).toBeNull();
    expect(await t.query(api.tenants.publicCatalog, { slug: "Bad Slug!" })).toBeNull();
  });

  it("anonymous requests succeed without identity", async () => {
    const t = makeT();
    expect(await t.query(api.tenants.listPublicTools, {})).toEqual([]);
  });
});

describe("invites", () => {
  async function setup() {
    const t = makeT();
    const admin = await mkUser(t, "admin");
    const member = await mkUser(t, "member");
    const joiner = await mkUser(t, "joiner");
    const tid = await mkTenant(t, "oak-street");
    await join(t, tid, admin.id, "admin");
    await join(t, tid, member.id);
    return { t, admin, member, joiner, tid };
  }
  const sha = async (s: string) =>
    Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");

  it("create: returns token once, stores only SHA-256, token is >=128-bit base64url, audited without token", async () => {
    const { t, admin, tid } = await setup();
    const res = await asUser(t, admin).mutation(api.invites.create, { tenantId: tid, ttlDays: 3, requiresApproval: false });
    expect(res.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const dump = await t.run(async (ctx) => ({
      invites: await ctx.db.query("invites").collect(),
      audit: await ctx.db.query("auditLog").collect(),
    }));
    expect(JSON.stringify(dump)).not.toContain(res.token);
    expect(dump.invites[0].tokenHash).toBe(await sha(res.token));
    expect(dump.audit.some((a) => a.action === "invite.created")).toBe(true);
    const res2 = await asUser(t, admin).mutation(api.invites.create, { tenantId: tid, ttlDays: 1, requiresApproval: true });
    expect(res2.token).not.toBe(res.token);
    expect(res.expiresAt - Date.now()).toBeLessThanOrEqual(3 * 86_400_000);
  });

  it("create: validates ttl/maxUses and requires tenant admin", async () => {
    const { t, admin, member, tid } = await setup();
    const as = asUser(t, admin);
    for (const ttlDays of [0, 8, 1.5, -1, NaN]) {
      await expectCode(as.mutation(api.invites.create, { tenantId: tid, ttlDays, requiresApproval: false }), "INVALID_INPUT");
    }
    for (const maxUses of [0, -2, 1.5, 100000]) {
      await expectCode(
        as.mutation(api.invites.create, { tenantId: tid, ttlDays: 1, maxUses, requiresApproval: false }),
        "INVALID_INPUT",
      );
    }
    await expectCode(
      asUser(t, member).mutation(api.invites.create, { tenantId: tid, ttlDays: 1, requiresApproval: false }),
      "FORBIDDEN",
    );
    await expectCode(t.mutation(api.invites.create, { tenantId: tid, ttlDays: 1, requiresApproval: false }), "UNAUTHENTICATED");
  });

  it("redeem: valid invite makes active member and sets active neighbourhood", async () => {
    const { t, admin, joiner, tid } = await setup();
    const { token } = await asUser(t, admin).mutation(api.invites.create, { tenantId: tid, ttlDays: 2, requiresApproval: false });
    const res = await asUser(t, joiner).mutation(api.invites.redeem, { token });
    expect(res).toEqual({ status: "active", tenantSlug: "oak-street" });
    const { m, u, inv } = await t.run(async (ctx) => ({
      m: await ctx.db
        .query("memberships")
        .withIndex("by_tenant_user", (q) => q.eq("tenantId", tid).eq("userId", joiner.id))
        .unique(),
      u: await ctx.db.get(joiner.id),
      inv: (await ctx.db.query("invites").collect())[0],
    }));
    expect(m).toMatchObject({ role: "member", status: "active", trustedLender: false });
    expect(u?.lastTenantId).toBe(tid);
    expect(inv.uses).toBe(1);
  });

  it("redeem: approval-required invite gives pending membership", async () => {
    const { t, admin, joiner, tid } = await setup();
    const { token } = await asUser(t, admin).mutation(api.invites.create, { tenantId: tid, ttlDays: 2, requiresApproval: true });
    const res = await asUser(t, joiner).mutation(api.invites.redeem, { token });
    expect(res.status).toBe("pending");
    // pending user cannot see tenant
    expect(await asUser(t, joiner).query(api.tenants.bySlug, { slug: "oak-street" })).toBeNull();
    expect((await t.run((ctx) => ctx.db.get(joiner.id)))?.lastTenantId).toBeUndefined();
    // redeeming again while pending does not consume another use
    const again = await asUser(t, joiner).mutation(api.invites.redeem, { token });
    expect(again.status).toBe("pending");
    const inv = await t.run(async (ctx) => (await ctx.db.query("invites").collect())[0]);
    expect(inv.uses).toBe(1);
  });

  it("redeem: expired, revoked, used-up and unknown tokens give a generic { status: invalid } without creating membership", async () => {
    const { t, admin, joiner, tid } = await setup();
    const as = asUser(t, admin);
    const expired = await as.mutation(api.invites.create, { tenantId: tid, ttlDays: 1, requiresApproval: false });
    await t.run((ctx) => ctx.db.patch(expired.inviteId, { expiresAt: Date.now() - 1000 }));
    const revoked = await as.mutation(api.invites.create, { tenantId: tid, ttlDays: 1, requiresApproval: false });
    await as.mutation(api.invites.revoke, { tenantId: tid, inviteId: revoked.inviteId });
    const usedUp = await as.mutation(api.invites.create, { tenantId: tid, ttlDays: 1, maxUses: 1, requiresApproval: false });
    const other = await mkUser(t, "other");
    await asUser(t, other).mutation(api.invites.redeem, { token: usedUp.token });

    const j = asUser(t, joiner);
    for (const token of [expired.token, revoked.token, usedUp.token, "nonsense", "", "x".repeat(500)]) {
      const res = await j.mutation(api.invites.redeem, { token });
      expect(res).toEqual({ status: "invalid", tenantSlug: "" });
      expect(JSON.stringify(res)).not.toContain("oak");
    }
    const ms = await t.run((ctx) =>
      ctx.db
        .query("memberships")
        .withIndex("by_tenant_user", (q) => q.eq("tenantId", tid).eq("userId", joiner.id))
        .collect(),
    );
    expect(ms).toHaveLength(0);
  });

  it("redeem: already-member returns already_member, no second membership and no use increment", async () => {
    const { t, admin, member, tid } = await setup();
    const { token } = await asUser(t, admin).mutation(api.invites.create, { tenantId: tid, ttlDays: 2, maxUses: 5, requiresApproval: false });
    const res = await asUser(t, member).mutation(api.invites.redeem, { token });
    expect(res).toEqual({ status: "already_member", tenantSlug: "oak-street" });
    const { ms, inv } = await t.run(async (ctx) => ({
      ms: await ctx.db
        .query("memberships")
        .withIndex("by_tenant_user", (q) => q.eq("tenantId", tid).eq("userId", member.id))
        .collect(),
      inv: (await ctx.db.query("invites").collect())[0],
    }));
    expect(ms).toHaveLength(1);
    expect(inv.uses).toBe(0);
  });

  it("redeem: removed member rejoins as plain member, resetting role and trust", async () => {
    const { t, admin, tid } = await setup();
    const ex = await mkUser(t, "ex");
    // Insert through the trigger-wrapped db so the membership aggregate stays consistent.
    await t.run(async (ctx) => {
      const db = triggers.wrapDB(ctx).db;
      await db.insert("memberships", { tenantId: tid, userId: ex.id, role: "admin", trustedLender: true, status: "removed", joinedAt: 1 });
    });
    const { token } = await asUser(t, admin).mutation(api.invites.create, { tenantId: tid, ttlDays: 2, requiresApproval: false });
    expect((await asUser(t, ex).mutation(api.invites.redeem, { token })).status).toBe("active");
    const ms = await t.run((ctx) =>
      ctx.db
        .query("memberships")
        .withIndex("by_tenant_user", (q) => q.eq("tenantId", tid).eq("userId", ex.id))
        .collect(),
    );
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ role: "member", trustedLender: false, status: "active" });
  });

  it("redeem: anonymous is UNAUTHENTICATED", async () => {
    const { t } = await setup();
    await expectCode(t.mutation(api.invites.redeem, { token: "x" }), "UNAUTHENTICATED");
  });

  it("redeem: 11th successful-path call in an hour is RATE_LIMITED", async () => {
    const { t, admin, member, tid } = await setup();
    const { token } = await asUser(t, admin).mutation(api.invites.create, { tenantId: tid, ttlDays: 2, requiresApproval: false });
    const m = asUser(t, member);
    for (let i = 0; i < 10; i++) {
      expect((await m.mutation(api.invites.redeem, { token })).status).toBe("already_member");
    }
    await expectCode(m.mutation(api.invites.redeem, { token }), "RATE_LIMITED");
  });

  it("redeem: invalid guesses consume the limiter: 11th call (even valid) is RATE_LIMITED", async () => {
    const { t, admin, joiner, tid } = await setup();
    const { token } = await asUser(t, admin).mutation(api.invites.create, { tenantId: tid, ttlDays: 2, requiresApproval: false });
    const j = asUser(t, joiner);
    for (let i = 0; i < 10; i++) {
      const res = await j.mutation(api.invites.redeem, { token: `bogus-${i}-${Math.random()}` });
      expect(res).toEqual({ status: "invalid", tenantSlug: "" });
    }
    await expectCode(j.mutation(api.invites.redeem, { token }), "RATE_LIMITED");
  });

  async function seedMember(t: Awaited<ReturnType<typeof setup>>["t"], tid: Awaited<ReturnType<typeof setup>>["tid"], userId: Awaited<ReturnType<typeof mkUser>>["id"]) {
    return await t.run(async (ctx) => {
      const db = triggers.wrapDB(ctx).db;
      return await db.insert("memberships", { tenantId: tid, userId, role: "member", trustedLender: false, status: "active", joinedAt: 1 });
    });
  }
  const membershipOf = (t: Awaited<ReturnType<typeof setup>>["t"], tid: Awaited<ReturnType<typeof setup>>["tid"], userId: Awaited<ReturnType<typeof mkUser>>["id"]) =>
    t.run((ctx) =>
      ctx.db
        .query("memberships")
        .withIndex("by_tenant_user", (q) => q.eq("tenantId", tid).eq("userId", userId))
        .unique(),
    );

  it("redeem: admin-removed member rejoining a no-approval invite goes to pending, approve clears the flag", async () => {
    const { t, admin, tid } = await setup();
    const ex = await mkUser(t, "ex-removed");
    const mid = await seedMember(t, tid, ex.id);
    const as = asUser(t, admin);
    await as.mutation(api.members.remove, { tenantId: tid, membershipId: mid });
    expect((await membershipOf(t, tid, ex.id))?.removedByAdmin).toBe(true);
    await t.run((ctx) => ctx.db.patch(ex.id, { lastTenantId: undefined }));
    const { token } = await as.mutation(api.invites.create, { tenantId: tid, ttlDays: 2, requiresApproval: false });
    expect((await asUser(t, ex).mutation(api.invites.redeem, { token })).status).toBe("pending");
    expect((await t.run((ctx) => ctx.db.get(ex.id)))?.lastTenantId).toBeUndefined();
    expect(await membershipOf(t, tid, ex.id)).toMatchObject({ status: "pending", removedByAdmin: true });
    await as.mutation(api.members.approve, { tenantId: tid, membershipId: mid });
    const after = await membershipOf(t, tid, ex.id);
    expect(after?.status).toBe("active");
    expect(after?.removedByAdmin).toBeUndefined();
  });

  it("redeem: rejected member rejoining a no-approval invite goes to pending again", async () => {
    const { t, admin, tid } = await setup();
    const as = asUser(t, admin);
    const u = await mkUser(t, "rejected");
    const inv1 = await as.mutation(api.invites.create, { tenantId: tid, ttlDays: 2, requiresApproval: true });
    expect((await asUser(t, u).mutation(api.invites.redeem, { token: inv1.token })).status).toBe("pending");
    const m = await membershipOf(t, tid, u.id);
    await as.mutation(api.members.reject, { tenantId: tid, membershipId: m!._id });
    const inv2 = await as.mutation(api.invites.create, { tenantId: tid, ttlDays: 2, requiresApproval: false });
    expect((await asUser(t, u).mutation(api.invites.redeem, { token: inv2.token })).status).toBe("pending");
  });

  it("redeem: a member who left voluntarily rejoins as active", async () => {
    const { t, admin, tid } = await setup();
    const u = await mkUser(t, "leaver");
    await seedMember(t, tid, u.id);
    await asUser(t, u).mutation(api.members.leave, { tenantId: tid });
    expect((await membershipOf(t, tid, u.id))?.removedByAdmin).toBeUndefined();
    const { token } = await asUser(t, admin).mutation(api.invites.create, { tenantId: tid, ttlDays: 2, requiresApproval: false });
    expect((await asUser(t, u).mutation(api.invites.redeem, { token })).status).toBe("active");
  });

  it("revoke/list: tenant admin only, cross-tenant invite is NOT_FOUND, list reflects state", async () => {
    const { t, admin, member, tid } = await setup();
    const tid2 = await mkTenant(t, "elm-street");
    const admin2 = await mkUser(t, "admin2");
    await join(t, tid2, admin2.id, "admin");
    const as = asUser(t, admin);
    const inv = await as.mutation(api.invites.create, { tenantId: tid, ttlDays: 2, maxUses: 1, requiresApproval: true });
    let rows = await as.query(api.invites.list, { tenantId: tid });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ uses: 0, maxUses: 1, requiresApproval: true, revokedAt: null, active: true });
    expect(Object.keys(rows[0])).not.toContain("tokenHash");

    await expectCode(asUser(t, member).query(api.invites.list, { tenantId: tid }), "FORBIDDEN");
    await expectCode(asUser(t, member).mutation(api.invites.revoke, { tenantId: tid, inviteId: inv.inviteId }), "FORBIDDEN");
    // admin of another tenant: tenant 1 is invisible
    await expectCode(asUser(t, admin2).query(api.invites.list, { tenantId: tid }), "NOT_FOUND");
    // invite id from tenant 1 used against tenant 2
    await expectCode(asUser(t, admin2).mutation(api.invites.revoke, { tenantId: tid2, inviteId: inv.inviteId }), "NOT_FOUND");

    await as.mutation(api.invites.revoke, { tenantId: tid, inviteId: inv.inviteId });
    await as.mutation(api.invites.revoke, { tenantId: tid, inviteId: inv.inviteId }); // idempotent
    rows = await as.query(api.invites.list, { tenantId: tid });
    expect(rows[0].active).toBe(false);
    expect(rows[0].revokedAt).not.toBeNull();
    const audits = await t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(audits.filter((a) => a.action === "invite.revoked")).toHaveLength(1);
  });
});
