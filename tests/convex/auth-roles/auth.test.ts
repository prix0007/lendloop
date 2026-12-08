import { describe, expect, it } from "vitest";
import { makeT, asUser, grantOversight, type T } from "../harness";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  loadConversationAs,
  loadLoanAs,
  loadTool,
  requireMember,
  requirePlatformAdmin,
  requireTenantAdmin,
  requireUser,
  type ConversationAccess,
  type LoanRole,
} from "../../../convex/lib/auth";
import { readAppError } from "../../../convex/lib/errors";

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
const mkTenant = (t: T, slug: string) =>
  t.run((ctx) => ctx.db.insert("tenants", { slug, name: slug, publicCatalog: false, createdAt: 1 }));
const join = (
  t: T,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
  role: "admin" | "member" = "member",
  status: "active" | "pending" | "removed" = "active",
) =>
  t.run((ctx) =>
    ctx.db.insert("memberships", { tenantId, userId, role, trustedLender: false, status, joinedAt: 1 }),
  );

async function world() {
  const t = makeT();
  const tA = await mkTenant(t, "a");
  const tB = await mkTenant(t, "b");
  const owner = await mkUser(t, "owner");
  const borrower = await mkUser(t, "borrower");
  const other = await mkUser(t, "other");
  const admin = await mkUser(t, "admin");
  const pending = await mkUser(t, "pending");
  const removed = await mkUser(t, "removed");
  const outsider = await mkUser(t, "outsider");
  const psa = await mkUser(t, "psa", true);
  await join(t, tA, owner.id);
  await join(t, tA, borrower.id);
  await join(t, tA, other.id);
  await join(t, tA, admin.id, "admin");
  await join(t, tA, pending.id, "member", "pending");
  await join(t, tA, removed.id, "member", "removed");
  await join(t, tB, outsider.id, "admin");
  // psa has recorded oversight for both tenants (see oversight.test.ts for the grant itself).
  await grantOversight(t, psa.id, tA);
  await grantOversight(t, psa.id, tB);
  const toolId = await t.run((ctx) =>
    ctx.db.insert("tools", {
      tenantId: tA,
      ownerId: owner.id,
      name: "Drill",
      category: "power_tools",
      condition: "good",
      description: "d",
      isActive: true,
      createdAt: 1,
      updatedAt: 1,
    }),
  );
  const loanId = await t.run((ctx) =>
    ctx.db.insert("loans", {
      tenantId: tA,
      toolId,
      ownerId: owner.id,
      borrowerId: borrower.id,
      startDate: "2026-01-01",
      endDate: "2026-01-02",
      status: "pending",
      createdAt: 1,
    }),
  );
  return { t, tA, tB, owner, borrower, other, admin, pending, removed, outsider, psa, toolId, loanId };
}
type W = Awaited<ReturnType<typeof world>>;

const as = (w: W, u: U) => asUser(w.t, u);

describe("requireUser", () => {
  it("returns the user for a known identity", async () => {
    const w = await world();
    const u = await as(w, w.owner).run((ctx) => requireUser(ctx));
    expect(u._id).toBe(w.owner.id);
  });
  it("UNAUTHENTICATED with no identity", async () => {
    const w = await world();
    await expectCode(w.t.run((ctx) => requireUser(ctx)), "UNAUTHENTICATED");
  });
  it("UNAUTHENTICATED when identity has no users row", async () => {
    const w = await world();
    const ghost = w.t.withIdentity({ subject: "clerk_ghost" });
    await expectCode(ghost.run((ctx) => requireUser(ctx)), "UNAUTHENTICATED");
  });
});

describe("requirePlatformAdmin", () => {
  it("passes for platform admin, FORBIDDEN for others, UNAUTHENTICATED for anon", async () => {
    const w = await world();
    expect((await as(w, w.psa).run((ctx) => requirePlatformAdmin(ctx)))._id).toBe(w.psa.id);
    await expectCode(as(w, w.admin).run((ctx) => requirePlatformAdmin(ctx)), "FORBIDDEN");
    await expectCode(w.t.run((ctx) => requirePlatformAdmin(ctx)), "UNAUTHENTICATED");
  });
});

describe("requireMember", () => {
  it("active member passes without oversight", async () => {
    const w = await world();
    const v = await as(w, w.owner).run((ctx) => requireMember(ctx, w.tA));
    expect(v.membership?.userId).toBe(w.owner.id);
    expect(v.oversight).toBe(false);
    expect(v.isTenantAdmin).toBe(false);
  });
  it("tenant admin has isTenantAdmin", async () => {
    const w = await world();
    const v = await as(w, w.admin).run((ctx) => requireMember(ctx, w.tA));
    expect(v.isTenantAdmin).toBe(true);
  });
  it("pending, removed and non-members get NOT_FOUND", async () => {
    const w = await world();
    for (const u of [w.pending, w.removed, w.outsider]) {
      await expectCode(as(w, u).run((ctx) => requireMember(ctx, w.tA)), "NOT_FOUND");
    }
  });
  it("platform admin gets oversight with null membership", async () => {
    const w = await world();
    const v = await as(w, w.psa).run((ctx) => requireMember(ctx, w.tA));
    expect(v.oversight).toBe(true);
    expect(v.membership).toBeNull();
    expect(v.isTenantAdmin).toBe(true);
  });
  it("platform admin who is an active member is not in oversight", async () => {
    const w = await world();
    await join(w.t, w.tB, w.psa.id);
    const v = await as(w, w.psa).run((ctx) => requireMember(ctx, w.tB));
    expect(v.oversight).toBe(false);
    expect(v.membership).not.toBeNull();
  });
  it("UNAUTHENTICATED without identity; NOT_FOUND for deleted tenant", async () => {
    const w = await world();
    await expectCode(w.t.run((ctx) => requireMember(ctx, w.tA)), "UNAUTHENTICATED");
    const gone = await mkTenant(w.t, "gone");
    await w.t.run((ctx) => ctx.db.delete(gone));
    await expectCode(as(w, w.psa).run((ctx) => requireMember(ctx, gone)), "NOT_FOUND");
  });
});

describe("requireTenantAdmin", () => {
  it("admin passes", async () => {
    const w = await world();
    expect((await as(w, w.admin).run((ctx) => requireTenantAdmin(ctx, w.tA))).isTenantAdmin).toBe(true);
  });
  it("member is FORBIDDEN, non-member is NOT_FOUND", async () => {
    const w = await world();
    await expectCode(as(w, w.owner).run((ctx) => requireTenantAdmin(ctx, w.tA)), "FORBIDDEN");
    await expectCode(as(w, w.pending).run((ctx) => requireTenantAdmin(ctx, w.tA)), "NOT_FOUND");
  });
  it("admin of another tenant is NOT_FOUND here", async () => {
    const w = await world();
    await expectCode(as(w, w.outsider).run((ctx) => requireTenantAdmin(ctx, w.tA)), "NOT_FOUND");
  });
  it("platform admin passes in oversight", async () => {
    const w = await world();
    const v = await as(w, w.psa).run((ctx) => requireTenantAdmin(ctx, w.tA));
    expect(v.oversight).toBe(true);
  });
});

describe("loadTool", () => {
  it("loads active tool in tenant", async () => {
    const w = await world();
    const tool = await as(w, w.other).run(async (ctx) => {
      const v = await requireMember(ctx, w.tA);
      return loadTool(ctx, w.tA, w.toolId, v);
    });
    expect(tool._id).toBe(w.toolId);
  });
  it("foreign tenant and missing id are NOT_FOUND", async () => {
    const w = await world();
    await expectCode(
      as(w, w.outsider).run(async (ctx) => {
        const v = await requireMember(ctx, w.tB);
        return loadTool(ctx, w.tB, w.toolId, v);
      }),
      "NOT_FOUND",
    );
    await w.t.run((ctx) => ctx.db.delete(w.toolId));
    await expectCode(
      as(w, w.owner).run(async (ctx) => loadTool(ctx, w.tA, w.toolId, await requireMember(ctx, w.tA))),
      "NOT_FOUND",
    );
  });
  it("inactive is NOT_FOUND unless includeInactive", async () => {
    const w = await world();
    await w.t.run((ctx) => ctx.db.patch(w.toolId, { isActive: false }));
    await expectCode(
      as(w, w.owner).run(async (ctx) => loadTool(ctx, w.tA, w.toolId, await requireMember(ctx, w.tA))),
      "NOT_FOUND",
    );
    const tool = await as(w, w.owner).run(async (ctx) =>
      loadTool(ctx, w.tA, w.toolId, await requireMember(ctx, w.tA), { includeInactive: true }),
    );
    expect(tool.isActive).toBe(false);
  });
  it("requireOwner: owner ok, non-owner and admin NOT_FOUND", async () => {
    const w = await world();
    const run = (u: U) =>
      as(w, u).run(async (ctx) =>
        loadTool(ctx, w.tA, w.toolId, await requireMember(ctx, w.tA), { requireOwner: true }),
      );
    expect((await run(w.owner))._id).toBe(w.toolId);
    await expectCode(run(w.other), "NOT_FOUND");
    await expectCode(run(w.admin), "NOT_FOUND");
  });
});

describe("loadLoanAs", () => {
  const call = (w: W, u: U, role: LoanRole, tenant?: Id<"tenants">) =>
    as(w, u).run(async (ctx) => {
      const v = await requireMember(ctx, w.tA);
      return loadLoanAs(ctx, tenant ?? w.tA, w.loanId, v, role);
    });
  it("owner / borrower / participant matrix", async () => {
    const w = await world();
    expect((await call(w, w.owner, "owner"))._id).toBe(w.loanId);
    expect((await call(w, w.borrower, "borrower"))._id).toBe(w.loanId);
    expect((await call(w, w.owner, "participant"))._id).toBe(w.loanId);
    expect((await call(w, w.borrower, "participant"))._id).toBe(w.loanId);
    await expectCode(call(w, w.borrower, "owner"), "NOT_FOUND");
    await expectCode(call(w, w.owner, "borrower"), "NOT_FOUND");
    await expectCode(call(w, w.other, "participant"), "NOT_FOUND");
  });
  it("admins only via participantOrAdmin, never owner/borrower powers", async () => {
    const w = await world();
    expect((await call(w, w.admin, "participantOrAdmin"))._id).toBe(w.loanId);
    expect((await call(w, w.psa, "participantOrAdmin"))._id).toBe(w.loanId);
    await expectCode(call(w, w.admin, "owner"), "NOT_FOUND");
    await expectCode(call(w, w.admin, "borrower"), "NOT_FOUND");
    await expectCode(call(w, w.admin, "participant"), "NOT_FOUND");
    await expectCode(call(w, w.other, "participantOrAdmin"), "NOT_FOUND");
  });
  it("foreign tenant is NOT_FOUND", async () => {
    const w = await world();
    await expectCode(call(w, w.owner, "owner", w.tB), "NOT_FOUND");
  });
});

describe("loadConversationAs", () => {
  async function convos(w: W) {
    const loanConv = await w.t.run((ctx) =>
      ctx.db.insert("conversations", {
        tenantId: w.tA, kind: "loan", loanId: w.loanId, lastMessageAt: 1, readOnly: false, createdAt: 1,
      }),
    );
    const channel = await w.t.run((ctx) =>
      ctx.db.insert("conversations", {
        tenantId: w.tA, kind: "channel", lastMessageAt: 1, readOnly: false, createdAt: 1,
      }),
    );
    const [a, b] = [w.owner.id, w.borrower.id].sort();
    const dm = await w.t.run((ctx) =>
      ctx.db.insert("conversations", {
        tenantId: w.tA, kind: "dm", dmKey: `${a}:${b}`, lastMessageAt: 1, readOnly: false, createdAt: 1,
      }),
    );
    return { loanConv, channel, dm };
  }
  const call = (
    w: W,
    u: U,
    id: Id<"conversations">,
    access: ConversationAccess,
    tenant?: Id<"tenants">,
  ) =>
    as(w, u).run(async (ctx) => {
      const v = await requireMember(ctx, w.tA);
      return loadConversationAs(ctx, tenant ?? w.tA, id, v, access);
    });
  const ok = async (p: Promise<{ _id: Id<"conversations"> }>, id: Id<"conversations">) =>
    expect((await p)._id).toBe(id);

  it("loan thread: participants read+post, admins read+moderate only, outsider NOT_FOUND", async () => {
    const w = await world();
    const { loanConv } = await convos(w);
    for (const u of [w.owner, w.borrower]) {
      await ok(call(w, u, loanConv, "read"), loanConv);
      await ok(call(w, u, loanConv, "post"), loanConv);
    }
    for (const u of [w.admin, w.psa]) {
      await ok(call(w, u, loanConv, "read"), loanConv);
      await ok(call(w, u, loanConv, "moderate"), loanConv);
      await expectCode(call(w, u, loanConv, "post"), "NOT_FOUND");
    }
    await expectCode(call(w, w.other, loanConv, "read"), "NOT_FOUND");
    await expectCode(call(w, w.owner, loanConv, "moderate"), "NOT_FOUND");
  });
  it("channel: members read+post, admin moderate, platform admin cannot post", async () => {
    const w = await world();
    const { channel } = await convos(w);
    await ok(call(w, w.other, channel, "read"), channel);
    await ok(call(w, w.other, channel, "post"), channel);
    await expectCode(call(w, w.other, channel, "moderate"), "NOT_FOUND");
    await ok(call(w, w.admin, channel, "moderate"), channel);
    await ok(call(w, w.admin, channel, "post"), channel);
    await ok(call(w, w.psa, channel, "read"), channel);
    await expectCode(call(w, w.psa, channel, "post"), "NOT_FOUND");
  });
  it("removed member loses channel access", async () => {
    const w = await world();
    const { channel } = await convos(w);
    await expectCode(call(w, w.removed, channel, "read"), "NOT_FOUND");
    await expectCode(call(w, w.pending, channel, "read"), "NOT_FOUND");
    // member removed after having access
    await w.t.run(async (ctx) => {
      const m = await ctx.db
        .query("memberships")
        .withIndex("by_tenant_user", (q) => q.eq("tenantId", w.tA).eq("userId", w.other.id))
        .unique();
      await ctx.db.patch(m!._id, { status: "removed" });
    });
    await expectCode(call(w, w.other, channel, "read"), "NOT_FOUND");
  });
  it("dm: participants only; admin only after a message is reported", async () => {
    const w = await world();
    const { dm } = await convos(w);
    await ok(call(w, w.owner, dm, "read"), dm);
    await ok(call(w, w.borrower, dm, "post"), dm);
    await expectCode(call(w, w.other, dm, "read"), "NOT_FOUND");
    await expectCode(call(w, w.admin, dm, "read"), "NOT_FOUND");
    await expectCode(call(w, w.admin, dm, "moderate"), "NOT_FOUND");
    await expectCode(call(w, w.psa, dm, "read"), "NOT_FOUND");
    await w.t.run((ctx) =>
      ctx.db.insert("messages", {
        conversationId: dm, tenantId: w.tA, authorId: w.owner.id, body: "x", createdAt: 1, reported: true,
      }),
    );
    await ok(call(w, w.admin, dm, "read"), dm);
    await ok(call(w, w.admin, dm, "moderate"), dm);
    await ok(call(w, w.psa, dm, "read"), dm);
    await expectCode(call(w, w.admin, dm, "post"), "NOT_FOUND");
    await expectCode(call(w, w.other, dm, "read"), "NOT_FOUND");
  });
  it("foreign-tenant conversation and missing id are NOT_FOUND", async () => {
    const w = await world();
    const foreign = await w.t.run((ctx) =>
      ctx.db.insert("conversations", {
        tenantId: w.tB, kind: "channel", lastMessageAt: 1, readOnly: false, createdAt: 1,
      }),
    );
    await expectCode(call(w, w.owner, foreign, "read"), "NOT_FOUND");
    await expectCode(call(w, w.psa, foreign, "read"), "NOT_FOUND");
    await w.t.run((ctx) => ctx.db.delete(foreign));
    await expectCode(call(w, w.owner, foreign, "read"), "NOT_FOUND");
  });
});
