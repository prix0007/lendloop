/** Spec neighbourhood-requests (change add-neighbourhood-requests). */
import { describe, expect, it } from "vitest";
import { api, internal } from "../../../convex/_generated/api";
import { asUser, makeT, seedRun, type T } from "../harness";

type U = { id: import("../../../convex/_generated/dataModel").Id<"users">; clerkId: string; email: string; firstName: string };

async function seed(t: T) {
  return await seedRun(t, async (ctx) => {
    const now = Date.now();
    const mk = async (n: string, platformAdmin = false): Promise<U> => {
      const clerkId = `c_${n}`;
      const email = `${n.toLowerCase()}@x.test`;
      const id = await ctx.db.insert("users", { clerkId, email, firstName: n, platformAdmin, createdAt: now });
      return { id, clerkId, email, firstName: n };
    };
    const asker = await mk("Asha");
    const other = await mk("Omar");
    const platform = await mk("Pat", true);
    await ctx.db.insert("tenants", { slug: "taken", name: "Taken", publicCatalog: true, createdAt: now });
    return { asker, other, platform };
  });
}

async function code(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as { data?: { code?: string } }).data?.code ?? `RAW:${String(e)}`;
  }
}

const valid = { name: "Elm Row", slug: "elm-row", reason: "Our street shares a lot already" };

describe("tenantRequests.submit", () => {
  it("stores a pending request the requester can see, and audits it", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await asUser(t, s.asker).mutation(api.tenantRequests.submit, valid);
    const mine = await asUser(t, s.asker).query(api.tenantRequests.listMine, {});
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ _id: id, name: "Elm Row", slug: "elm-row", status: "pending" });
    const audit = await t.run((ctx) =>
      ctx.db.query("auditLog").withIndex("by_target", (q) => q.eq("targetType", "tenantRequest").eq("targetId", id)).collect(),
    );
    expect(audit.map((a) => a.action)).toEqual(["tenant_request.submitted"]);
  });

  it("lowercases the slug and validates name, slug and reason", async () => {
    const t = makeT();
    const s = await seed(t);
    const me = asUser(t, s.asker);
    expect(await code(me.mutation(api.tenantRequests.submit, { ...valid, slug: "a" }))).toBe("INVALID_INPUT");
    expect(await code(me.mutation(api.tenantRequests.submit, { ...valid, name: "  " }))).toBe("INVALID_INPUT");
    expect(await code(me.mutation(api.tenantRequests.submit, { ...valid, reason: "x".repeat(301) }))).toBe("INVALID_INPUT");
    await me.mutation(api.tenantRequests.submit, { ...valid, slug: "Elm-Row" });
    expect((await me.query(api.tenantRequests.listMine, {}))[0].slug).toBe("elm-row");
  });

  it("allows one pending request per user", async () => {
    const t = makeT();
    const s = await seed(t);
    const me = asUser(t, s.asker);
    await me.mutation(api.tenantRequests.submit, valid);
    expect(await code(me.mutation(api.tenantRequests.submit, { ...valid, slug: "other-slug" }))).toBe("CONFLICT");
  });

  it("rejects a slug used by a neighbourhood or another pending request", async () => {
    const t = makeT();
    const s = await seed(t);
    expect(await code(asUser(t, s.asker).mutation(api.tenantRequests.submit, { ...valid, slug: "taken" }))).toBe("CONFLICT");
    await asUser(t, s.asker).mutation(api.tenantRequests.submit, valid);
    expect(await code(asUser(t, s.other).mutation(api.tenantRequests.submit, valid))).toBe("CONFLICT");
  });

  it("rate-limits to 3 submissions per day", async () => {
    const t = makeT();
    const s = await seed(t);
    const me = asUser(t, s.asker);
    for (let i = 0; i < 3; i++) {
      const id = await me.mutation(api.tenantRequests.submit, { ...valid, slug: `elm-${i}` });
      await me.mutation(api.tenantRequests.withdraw, { requestId: id });
    }
    expect(await code(me.mutation(api.tenantRequests.submit, { ...valid, slug: "elm-9" }))).toBe("RATE_LIMITED");
  });

  it("rejects anonymous callers", async () => {
    const t = makeT();
    await seed(t);
    expect(await code(t.mutation(api.tenantRequests.submit, valid))).toBe("UNAUTHENTICATED");
  });
});

describe("review", () => {
  it("lists pending requests oldest first, with requester name and email, for platform admins only", async () => {
    const t = makeT();
    const s = await seed(t);
    await asUser(t, s.asker).mutation(api.tenantRequests.submit, valid);
    await asUser(t, s.other).mutation(api.tenantRequests.submit, { ...valid, slug: "oak-lane" });
    const pending = await asUser(t, s.platform).query(api.tenantRequests.listPending, {});
    expect(pending.map((r) => r.slug)).toEqual(["elm-row", "oak-lane"]);
    expect(pending[0]).toMatchObject({ requesterFirstName: "Asha", requesterEmail: "asha@x.test", reason: valid.reason });
    expect(await asUser(t, s.platform).query(api.tenantRequests.pendingCount, {})).toBe(2);
    expect(await code(asUser(t, s.asker).query(api.tenantRequests.listPending, {}))).toBe("FORBIDDEN");
  });

  it("approval creates a private neighbourhood with the requester as admin", async () => {
    const t = makeT();
    const s = await seed(t);
    const requestId = await asUser(t, s.asker).mutation(api.tenantRequests.submit, valid);
    const tenantId = await asUser(t, s.platform).mutation(api.tenantRequests.approve, { requestId });

    const tenant = await t.run((ctx) => ctx.db.get(tenantId));
    expect(tenant).toMatchObject({ slug: "elm-row", name: "Elm Row", publicCatalog: false });
    const memberships = await asUser(t, s.asker).query(api.tenants.myMemberships, {});
    expect(memberships).toEqual([expect.objectContaining({ slug: "elm-row", role: "admin", status: "active" })]);
    const mine = await asUser(t, s.asker).query(api.tenantRequests.listMine, {});
    expect(mine[0]).toMatchObject({ status: "approved", tenantSlug: "elm-row" });
    const channel = await t.run((ctx) =>
      ctx.db.query("conversations").filter((q) => q.eq(q.field("tenantId"), tenantId)).first(),
    );
    expect(channel?.kind).toBe("channel");
    const actions = await t.run(async (ctx) =>
      (await ctx.db.query("auditLog").withIndex("by_tenant_at", (q) => q.eq("tenantId", tenantId)).collect()).map(
        (a) => a.action,
      ),
    );
    expect([...actions].sort()).toEqual(
      ["chat.channel_created", "member.role_changed", "tenant.created", "tenant_request.approved"].sort(),
    );
    expect(await code(asUser(t, s.platform).mutation(api.tenantRequests.approve, { requestId }))).toBe("CONFLICT");
  });

  it("approval honours publicCatalog and fails if the slug was taken meanwhile", async () => {
    const t = makeT();
    const s = await seed(t);
    const r1 = await asUser(t, s.asker).mutation(api.tenantRequests.submit, valid);
    await asUser(t, s.platform).mutation(api.tenants.create, { slug: "elm-row", name: "Someone else" });
    expect(await code(asUser(t, s.platform).mutation(api.tenantRequests.approve, { requestId: r1 }))).toBe("CONFLICT");
    expect((await asUser(t, s.asker).query(api.tenantRequests.listMine, {}))[0].status).toBe("pending");

    const r2 = await asUser(t, s.other).mutation(api.tenantRequests.submit, { ...valid, slug: "oak-lane" });
    const tid = await asUser(t, s.platform).mutation(api.tenantRequests.approve, { requestId: r2, publicCatalog: true });
    expect((await t.run((ctx) => ctx.db.get(tid)))?.publicCatalog).toBe(true);
  });

  it("rejection shows the reason and frees the requester to ask again", async () => {
    const t = makeT();
    const s = await seed(t);
    const requestId = await asUser(t, s.asker).mutation(api.tenantRequests.submit, valid);
    await asUser(t, s.platform).mutation(api.tenantRequests.reject, { requestId, reason: "Please use your full street name" });
    const mine = await asUser(t, s.asker).query(api.tenantRequests.listMine, {});
    expect(mine[0]).toMatchObject({ status: "rejected", decisionReason: "Please use your full street name" });
    expect(await code(asUser(t, s.platform).mutation(api.tenantRequests.reject, { requestId }))).toBe("CONFLICT");
    await asUser(t, s.asker).mutation(api.tenantRequests.submit, valid);
  });

  it("non-admins cannot approve or reject", async () => {
    const t = makeT();
    const s = await seed(t);
    const requestId = await asUser(t, s.asker).mutation(api.tenantRequests.submit, valid);
    expect(await code(asUser(t, s.asker).mutation(api.tenantRequests.approve, { requestId }))).toBe("FORBIDDEN");
    expect(await code(asUser(t, s.asker).mutation(api.tenantRequests.reject, { requestId }))).toBe("FORBIDDEN");
  });
});

describe("withdraw and account deletion", () => {
  it("only the requester can withdraw; others get NOT_FOUND", async () => {
    const t = makeT();
    const s = await seed(t);
    const requestId = await asUser(t, s.asker).mutation(api.tenantRequests.submit, valid);
    expect(await code(asUser(t, s.other).mutation(api.tenantRequests.withdraw, { requestId }))).toBe("NOT_FOUND");
    await asUser(t, s.asker).mutation(api.tenantRequests.withdraw, { requestId });
    expect((await asUser(t, s.asker).query(api.tenantRequests.listMine, {}))[0].status).toBe("withdrawn");
  });

  it("deleting the account withdraws pending requests and clears reasons; approval then fails", async () => {
    const t = makeT();
    const s = await seed(t);
    const requestId = await asUser(t, s.asker).mutation(api.tenantRequests.submit, valid);
    await t.mutation(internal.users.removeFromClerk, { clerkId: s.asker.clerkId });
    const row = await t.run((ctx) => ctx.db.get(requestId));
    expect(row?.status).toBe("withdrawn");
    expect(row?.reason).toBeUndefined();
    expect(await code(asUser(t, s.platform).mutation(api.tenantRequests.approve, { requestId }))).toBe("CONFLICT");
  });
});
