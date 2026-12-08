import { describe, expect, it } from "vitest";
import { Webhook } from "svix";
import { api } from "../../../convex/_generated/api";
import { asUser } from "../harness";
import { auditFor, expectCode, join, makeT, mkTenant, mkUser } from "./helpers";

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
    await expectCode(t.query(api.users.me, {}), "UNAUTHENTICATED");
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
