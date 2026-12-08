import { afterEach, describe, expect, it, vi } from "vitest";
import { Webhook } from "svix";
import { api, internal } from "../../../convex/_generated/api";
import { asUser } from "../harness";
import { auditFor, expectCode, join, makeT, mkTenant, mkUser, remainingWork, seedBulkWork } from "./helpers";
import { asClerk, clerkOf, enqueue, seedTenant } from "../integration/fixtures";

const SECRET = "whsec_" + Buffer.from("lendloop-test-secret-0123456789ab").toString("base64");

async function post(t: ReturnType<typeof makeT>, body: unknown, opts: { sign?: boolean; secret?: string } = {}) {
  const payload = JSON.stringify(body);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.sign !== false) {
    const id = "msg_1";
    const ts = new Date();
    const sig = new Webhook(opts.secret ?? SECRET).sign(id, ts, payload);
    headers["svix-id"] = id;
    headers["svix-timestamp"] = String(Math.floor(ts.getTime() / 1000));
    headers["svix-signature"] = sig;
  }
  return t.fetch("/clerk-webhook", { method: "POST", headers, body: payload });
}

const created = (id: string, email: string, first: string) => ({
  type: "user.created",
  data: {
    id,
    first_name: first,
    primary_email_address_id: "e2",
    email_addresses: [
      { id: "e1", email_address: "other@x.test" },
      { id: "e2", email_address: email },
    ],
  },
});

describe("users.me / users.ensure", () => {
  it("rejects anonymous callers with UNAUTHENTICATED", async () => {
    const t = makeT();
    expect(await t.query(api.users.me, {})).toBeNull();
    await expectCode(t.mutation(api.users.ensure, {}), "UNAUTHENTICATED");
  });

  it("first sign-in creates a non-admin user with no memberships; me returns it", async () => {
    const t = makeT();
    const c = t.withIdentity({ subject: "clerk_new", email: "New@Example.test", givenName: "Nia" });
    expect(await c.query(api.users.me, {})).toBeNull();
    const id = await c.mutation(api.users.ensure, {});
    const me = await c.query(api.users.me, {});
    expect(me).toMatchObject({
      _id: id,
      firstName: "Nia",
      email: "new@example.test",
      platformAdmin: false,
      lastTenantSlug: null,
    });
    const memberships = await t.run((ctx) => ctx.db.query("memberships").collect());
    expect(memberships).toHaveLength(0);
    expect(await auditFor(t, "user.created")).toHaveLength(1);
  });

  it("repeat provisioning is idempotent and never touches platformAdmin or memberships", async () => {
    const t = makeT();
    const admin = await mkUser(t, "root", true);
    const tenant = await mkTenant(t, "a");
    const mid = await join(t, tenant, admin.id, "admin");
    const c = t.withIdentity({ subject: admin.clerkId, email: "root@example.test", givenName: "Root" });
    const id1 = await c.mutation(api.users.ensure, {});
    const id2 = await c.mutation(api.users.ensure, {});
    expect(id1).toBe(id2);
    const users = await t.run((ctx) => ctx.db.query("users").collect());
    expect(users).toHaveLength(1);
    expect(users[0].platformAdmin).toBe(true);
    expect((await t.run((ctx) => ctx.db.get(mid)))?.role).toBe("admin");
    expect(await auditFor(t, "user.created")).toHaveLength(0);
  });

  it("rejects role-like args and me hides a lastTenant the user is not in", async () => {
    const t = makeT();
    const u = await mkUser(t, "lee");
    const tenant = await mkTenant(t, "gone");
    await t.run((ctx) => ctx.db.patch(u.id, { lastTenantId: tenant }));
    await expect(asUser(t, u).mutation(api.users.ensure, { platformAdmin: true } as never)).rejects.toBeDefined();
    expect((await asUser(t, u).query(api.users.me, {}))?.lastTenantSlug).toBeNull();
    await join(t, tenant, u.id);
    expect((await asUser(t, u).query(api.users.me, {}))?.lastTenantSlug).toBe("gone");
  });
});

describe("/clerk-webhook", () => {
  it("rejects missing and invalid signatures with 401 and writes nothing", async () => {
    process.env.CLERK_WEBHOOK_SECRET = SECRET;
    const t = makeT();
    const body = created("clerk_w1", "w1@x.test", "Wes");
    expect((await post(t, body, { sign: false })).status).toBe(401);
    const wrong = "whsec_" + Buffer.from("another-secret-another-secret-12").toString("base64");
    expect((await post(t, body, { secret: wrong })).status).toBe(401);
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(0);
  });

  it("user.created then user.updated upsert once; platformAdmin and memberships untouched", async () => {
    process.env.CLERK_WEBHOOK_SECRET = SECRET;
    const t = makeT();
    expect((await post(t, created("clerk_w2", "w2@x.test", "Wes"))).status).toBe(200);
    const u = (await t.run((ctx) => ctx.db.query("users").collect()))[0];
    expect(u).toMatchObject({ clerkId: "clerk_w2", email: "w2@x.test", firstName: "Wes", platformAdmin: false });
    await t.run((ctx) => ctx.db.patch(u._id, { platformAdmin: true }));
    const tenant = await mkTenant(t, "a");
    await join(t, tenant, u._id, "admin");
    const upd = created("clerk_w2", "w2b@x.test", "Wesley");
    upd.type = "user.updated";
    expect((await post(t, upd)).status).toBe(200);
    const users = await t.run((ctx) => ctx.db.query("users").collect());
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ email: "w2b@x.test", firstName: "Wesley", platformAdmin: true });
    const ms = await t.run((ctx) => ctx.db.query("memberships").collect());
    expect(ms).toHaveLength(1);
    expect(ms[0].role).toBe("admin");
  });

  it("user.deleted withdraws memberships and anonymises", async () => {
    process.env.CLERK_WEBHOOK_SECRET = SECRET;
    const t = makeT();
    const u = await mkUser(t, "dana", true);
    const other = await mkUser(t, "boss");
    const tenant = await mkTenant(t, "a");
    await join(t, tenant, other.id, "admin");
    const mid = await join(t, tenant, u.id, "member");
    const res = await post(t, { type: "user.deleted", data: { id: u.clerkId, deleted: true } });
    expect(res.status).toBe(200);
    const row = await t.run((ctx) => ctx.db.get(u.id));
    expect(row?.firstName).toBe("Deleted user");
    expect(row?.email).not.toContain("dana");
    expect(row?.platformAdmin).toBe(false);
    expect(row?.clerkId).not.toBe(u.clerkId);
    expect((await t.run((ctx) => ctx.db.get(mid)))?.status).toBe("removed");
    expect((await post(t, { type: "user.deleted", data: { id: "clerk_nobody" } })).status).toBe(200);
  });

  it("ignores unrelated events and rejects malformed payloads", async () => {
    process.env.CLERK_WEBHOOK_SECRET = SECRET;
    const t = makeT();
    expect((await post(t, { type: "session.created", data: { id: "s" } })).status).toBe(200);
    expect((await post(t, { type: "user.created", data: {} })).status).toBe(400);
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(0);
  });
});

afterEach(() => vi.useRealTimers());

const del = (t: ReturnType<typeof makeT>, clerkId: string) => t.mutation(internal.users.removeFromClerk, { clerkId });

describe("user.deleted: governance lock-out is audited, not blocked (CC6.3)", () => {
  it("sole tenant admin with other active members: membership removed and governance.admin_orphaned written", async () => {
    const t = makeT();
    const boss = await mkUser(t, "boss");
    const other = await mkUser(t, "other");
    const tenant = await mkTenant(t, "a");
    const mBoss = await join(t, tenant, boss.id, "admin");
    await join(t, tenant, other.id, "member");
    await del(t, boss.clerkId);
    expect((await t.run((ctx) => ctx.db.get(mBoss)))?.status).toBe("removed");
    const rows = await auditFor(t, "governance.admin_orphaned");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenantId: tenant, targetType: "tenant", targetId: tenant });
    expect(rows[0].metadata).toMatchObject({ userId: boss.id, source: "clerk" });
  });

  it("a tenant with a second admin writes no orphan entry; neither does an admin of an otherwise empty tenant", async () => {
    const t = makeT();
    const a1 = await mkUser(t, "a1");
    const a2 = await mkUser(t, "a2");
    const solo = await mkUser(t, "solo");
    const tenant = await mkTenant(t, "a");
    const empty = await mkTenant(t, "b");
    await join(t, tenant, a1.id, "admin");
    await join(t, tenant, a2.id, "admin");
    await join(t, empty, solo.id, "admin");
    await del(t, a1.clerkId);
    await del(t, solo.clerkId);
    expect(await auditFor(t, "governance.admin_orphaned")).toHaveLength(0);
    expect(await auditFor(t, "governance.platform_admin_orphaned")).toHaveLength(0);
  });

  it("sole platform admin: platformAdmin cleared and governance.platform_admin_orphaned written; a non-sole one writes none", async () => {
    const t = makeT();
    const root = await mkUser(t, "root", true);
    await del(t, root.clerkId);
    expect((await t.run((ctx) => ctx.db.get(root.id)))?.platformAdmin).toBe(false);
    const rows = await auditFor(t, "governance.platform_admin_orphaned");
    expect(rows).toHaveLength(1);
    expect(rows[0].metadata).toMatchObject({ scope: "platform", userId: root.id, source: "clerk" });

    const r1 = await mkUser(t, "r1", true);
    const r2 = await mkUser(t, "r2", true);
    await del(t, r1.clerkId);
    expect(await auditFor(t, "governance.platform_admin_orphaned")).toHaveLength(1);
    expect((await t.run((ctx) => ctx.db.get(r2.id)))?.platformAdmin).toBe(true);
  });

  it("withdraws a live membership even after more than 200 removed ones", async () => {
    const t = makeT();
    const u = await mkUser(t, "veteran");
    await t.run(async (raw) => {
      const db = (await import("../../../convex/lib/counters")).triggers.wrapDB(raw).db;
      for (let i = 0; i < 205; i++) {
        const tid = await db.insert("tenants", { slug: `old-${i}`, name: `old-${i}`, publicCatalog: false, createdAt: 1 });
        await db.insert("memberships", { tenantId: tid, userId: u.id, role: "member", trustedLender: false, status: "removed", joinedAt: 1 });
      }
    });
    const live = await mkTenant(t, "live");
    const mLive = await join(t, live, u.id, "member");
    await del(t, u.clerkId);
    expect((await t.run((ctx) => ctx.db.get(mLive)))?.status).toBe("removed");
  }, 30_000);
});

describe("user.deleted: erasure and tombstone (C1.2, P4.3, P5)", () => {
  it("late user.updated and ensure after user.deleted do not recreate the user", async () => {
    process.env.CLERK_WEBHOOK_SECRET = SECRET;
    const t = makeT();
    const u = await mkUser(t, "gone");
    expect((await post(t, { type: "user.deleted", data: { id: u.clerkId, deleted: true } })).status).toBe(200);
    const before = (await t.run((ctx) => ctx.db.query("users").collect())).length;
    const upd = created(u.clerkId, "gone@x.test", "Gone");
    upd.type = "user.updated";
    expect((await post(t, upd)).status).toBe(200);
    expect((await post(t, created(u.clerkId, "gone@x.test", "Gone"))).status).toBe(200);
    expect((await t.run((ctx) => ctx.db.query("users").collect())).length).toBe(before);
    const as = t.withIdentity({ subject: u.clerkId, email: "gone@x.test", givenName: "Gone" });
    await expectCode(as.mutation(api.users.ensure, {}), "UNAUTHENTICATED");
    expect((await t.run((ctx) => ctx.db.query("users").collect())).length).toBe(before);
  });

  it("user.deleted arriving before user.created still blocks the account", async () => {
    process.env.CLERK_WEBHOOK_SECRET = SECRET;
    const t = makeT();
    expect((await post(t, { type: "user.deleted", data: { id: "clerk_early" } })).status).toBe(200);
    expect((await post(t, created("clerk_early", "e@x.test", "Early"))).status).toBe(200);
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(0);
  });

  it("no outbox row keeps the deleted user's email or name, and requeue is refused", async () => {
    vi.useFakeTimers();
    const t = makeT();
    const s = await seedTenant(t);
    const toBorrower = await enqueue(t, s, "loan.approved"); // recipient = borrower, actor = owner
    const toOwner = await enqueue(t, s, "loan.requested"); // recipient = owner, actor = owner
    const borrower = await clerkOf(t, s.borrower);
    const owner = await clerkOf(t, s.owner);
    expect(JSON.stringify(await t.run((ctx) => ctx.db.query("outbox").collect()))).toContain(borrower.email);

    await del(t, borrower.clerkId);
    let dump = JSON.stringify(await t.run((ctx) => ctx.db.query("outbox").collect()));
    expect(dump).not.toContain(borrower.email);
    expect(dump).not.toContain("Barry");
    const bRow = (await t.run((ctx) => ctx.db.get(toBorrower)))!;
    expect(bRow).toMatchObject({ status: "failed", lastError: "recipient_deleted" });

    await del(t, owner.clerkId);
    dump = JSON.stringify(await t.run((ctx) => ctx.db.query("outbox").collect()));
    expect(dump).not.toContain(owner.email);
    expect(dump).not.toContain("Olive");
    expect((await t.run((ctx) => ctx.db.get(toOwner)))!.status).toBe("failed");

    const admin = await clerkOf(t, s.admin);
    for (const outboxId of [toBorrower, toOwner]) {
      await expectCode(asClerk(t, admin).mutation(api.admin.requeueOutbox, { tenantId: s.tenantId, outboxId }), "CONFLICT");
    }
  });
});

describe("user.deleted: bounded cleanup (A1.2)", () => {
  it("anonymises at once and the continuation withdraws the rest of 120 listings", async () => {
    vi.useFakeTimers();
    const t = makeT();
    const u = await mkUser(t, "bulk");
    const lender = await mkUser(t, "lender");
    const tenant = await mkTenant(t, "a");
    const m = await join(t, tenant, u.id, "member");
    await join(t, tenant, lender.id, "admin");
    await seedBulkWork(t, tenant, u.id, lender.id, { tools: 120, requests: 120 });
    await del(t, u.clerkId);
    const row = await t.run((ctx) => ctx.db.get(u.id));
    expect(row?.firstName).toBe("Deleted user");
    expect((await t.run((ctx) => ctx.db.get(m)))?.status).toBe("removed");
    expect((await remainingWork(t, tenant, u.id)).tools).toBe(70);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await remainingWork(t, tenant, u.id)).toEqual({ tools: 0, pending: 0 });
  }, 30_000);
});
