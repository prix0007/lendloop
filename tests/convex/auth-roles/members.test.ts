import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../../convex/_generated/api";
import { asUser } from "../harness";
import { triggers } from "../../../convex/lib/counters";
import { auditFor, expectCode, join, makeT, mkTenant, mkUser, remainingWork, seedBulkWork, type T } from "./helpers";

async function world() {
  const t = makeT();
  const tenant = await mkTenant(t, "a");
  const other = await mkTenant(t, "b");
  const admin = await mkUser(t, "admin");
  const admin2 = await mkUser(t, "admin2");
  const mem = await mkUser(t, "mem");
  const pend = await mkUser(t, "pend");
  const outsider = await mkUser(t, "outsider");
  const root = await mkUser(t, "root", true);
  const mAdmin = await join(t, tenant, admin.id, "admin");
  const mAdmin2 = await join(t, tenant, admin2.id, "admin");
  const mMem = await join(t, tenant, mem.id, "member");
  const mPend = await join(t, tenant, pend.id, "member", "pending");
  const mForeign = await join(t, other, outsider.id, "member");
  return { t, tenant, other, admin, admin2, mem, pend, outsider, root, mAdmin, mAdmin2, mMem, mPend, mForeign };
}

async function seedTool(t: T, tenantId: never, ownerId: never) {
  return t.run((raw) =>
    triggers.wrapDB(raw).db.insert("tools", {
      tenantId,
      ownerId,
      name: "Drill",
      category: "power_tools" as never,
      condition: "good" as never,
      description: "d",
      isActive: true,
      createdAt: 1,
      updatedAt: 1,
    }),
  );
}

describe("members: authorization", () => {
  it("members get FORBIDDEN on admin operations; non-members NOT_FOUND; anonymous UNAUTHENTICATED", async () => {
    const w = await world();
    const c = asUser(w.t, w.mem);
    await expectCode(c.query(api.members.list, { tenantId: w.tenant }), "FORBIDDEN");
    await expectCode(c.mutation(api.members.approve, { tenantId: w.tenant, membershipId: w.mPend }), "FORBIDDEN");
    await expectCode(c.mutation(api.members.reject, { tenantId: w.tenant, membershipId: w.mPend }), "FORBIDDEN");
    await expectCode(c.mutation(api.members.remove, { tenantId: w.tenant, membershipId: w.mAdmin }), "FORBIDDEN");
    await expectCode(
      c.mutation(api.members.setRole, { tenantId: w.tenant, membershipId: w.mMem, role: "admin" }),
      "FORBIDDEN",
    );
    await expectCode(
      c.mutation(api.members.setTrustedLender, { tenantId: w.tenant, membershipId: w.mMem, trusted: true }),
      "FORBIDDEN",
    );
    expect((await w.t.run((ctx) => ctx.db.get(w.mMem)))?.role).toBe("member");
    const o = asUser(w.t, w.outsider);
    await expectCode(o.query(api.members.list, { tenantId: w.tenant }), "NOT_FOUND");
    await expectCode(o.query(api.members.directory, { tenantId: w.tenant }), "NOT_FOUND");
    await expectCode(w.t.query(api.members.directory, { tenantId: w.tenant }), "UNAUTHENTICATED");
  });

  it("admin of A is only member of B: admin operation in B is FORBIDDEN", async () => {
    const w = await world();
    await join(w.t, w.other, w.admin.id, "member");
    await expectCode(asUser(w.t, w.admin).query(api.members.list, { tenantId: w.other }), "FORBIDDEN");
  });

  it("foreign membership ids are NOT_FOUND", async () => {
    const w = await world();
    await expectCode(
      asUser(w.t, w.admin).mutation(api.members.remove, { tenantId: w.tenant, membershipId: w.mForeign }),
      "NOT_FOUND",
    );
    await expectCode(
      asUser(w.t, w.admin).mutation(api.members.setRole, { tenantId: w.tenant, membershipId: w.mForeign, role: "admin" }),
      "NOT_FOUND",
    );
    expect((await w.t.run((ctx) => ctx.db.get(w.mForeign)))?.status).toBe("active");
  });

  it("platform admin works in oversight without a membership", async () => {
    const w = await world();
    await asUser(w.t, w.root).mutation(api.platform.recordOversight, { tenantId: w.tenant });
    const rows = await asUser(w.t, w.root).query(api.members.list, { tenantId: w.tenant });
    expect(rows.length).toBe(4);
    await asUser(w.t, w.root).mutation(api.members.approve, { tenantId: w.tenant, membershipId: w.mPend });
    expect((await auditFor(w.t, "member.approved"))[0].actorId).toBe(w.root.id);
  });
});

describe("members: list / directory", () => {
  it("list returns first names and filters by status, with no email", async () => {
    const w = await world();
    const all = await asUser(w.t, w.admin).query(api.members.list, { tenantId: w.tenant });
    expect(all).toHaveLength(4);
    expect(JSON.stringify(all)).not.toContain("@");
    const pending = await asUser(w.t, w.admin).query(api.members.list, { tenantId: w.tenant, status: "pending" });
    expect(pending.map((r) => r.firstName)).toEqual(["pend"]);
  });

  it("directory lists active members except the caller, hides pending", async () => {
    const w = await world();
    const dir = await asUser(w.t, w.mem).query(api.members.directory, { tenantId: w.tenant });
    expect(dir.map((d) => d.firstName).sort()).toEqual(["admin", "admin2"]);
  });
});

describe("members: approve / reject", () => {
  it("approve activates pending only and is audited; pending members see nothing before", async () => {
    const w = await world();
    await expectCode(asUser(w.t, w.pend).query(api.members.directory, { tenantId: w.tenant }), "NOT_FOUND");
    await asUser(w.t, w.admin).mutation(api.members.approve, { tenantId: w.tenant, membershipId: w.mPend });
    expect((await w.t.run((ctx) => ctx.db.get(w.mPend)))?.status).toBe("active");
    expect(await asUser(w.t, w.pend).query(api.members.directory, { tenantId: w.tenant })).toHaveLength(3);
    expect(await auditFor(w.t, "member.approved")).toHaveLength(1);
    await expectCode(
      asUser(w.t, w.admin).mutation(api.members.approve, { tenantId: w.tenant, membershipId: w.mPend }),
      "CONFLICT",
    );
  });

  it("reject removes pending, audited; cannot reject an active member", async () => {
    const w = await world();
    await asUser(w.t, w.admin).mutation(api.members.reject, { tenantId: w.tenant, membershipId: w.mPend });
    expect((await w.t.run((ctx) => ctx.db.get(w.mPend)))?.status).toBe("removed");
    expect(await auditFor(w.t, "member.rejected")).toHaveLength(1);
    await expectCode(
      asUser(w.t, w.admin).mutation(api.members.reject, { tenantId: w.tenant, membershipId: w.mMem }),
      "CONFLICT",
    );
  });
});

describe("members: roles and trusted lender", () => {
  it("promote and demote are audited with from/to and take effect immediately", async () => {
    const w = await world();
    await asUser(w.t, w.admin).mutation(api.members.setRole, { tenantId: w.tenant, membershipId: w.mMem, role: "admin" });
    // promoted member can now use admin operations
    expect(await asUser(w.t, w.mem).query(api.members.list, { tenantId: w.tenant })).toHaveLength(4);
    const a = await auditFor(w.t, "member.role_changed");
    expect(a[0]).toMatchObject({ actorId: w.admin.id, tenantId: w.tenant, targetId: w.mMem });
    expect(a[0].metadata).toMatchObject({ from: "member", to: "admin", userId: w.mem.id });
    await asUser(w.t, w.admin).mutation(api.members.setRole, { tenantId: w.tenant, membershipId: w.mMem, role: "member" });
    await expectCode(asUser(w.t, w.mem).query(api.members.list, { tenantId: w.tenant }), "FORBIDDEN");
  });

  it("cannot demote the last admin; can once another exists", async () => {
    const w = await world();
    await asUser(w.t, w.root).mutation(api.platform.recordOversight, { tenantId: w.tenant });
    await asUser(w.t, w.admin).mutation(api.members.setRole, { tenantId: w.tenant, membershipId: w.mAdmin2, role: "member" });
    await expectCode(
      asUser(w.t, w.admin).mutation(api.members.setRole, { tenantId: w.tenant, membershipId: w.mAdmin, role: "member" }),
      "CONFLICT",
    );
    await expectCode(
      asUser(w.t, w.root).mutation(api.members.setRole, { tenantId: w.tenant, membershipId: w.mAdmin, role: "member" }),
      "CONFLICT",
    );
    expect((await w.t.run((ctx) => ctx.db.get(w.mAdmin)))?.role).toBe("admin");
  });

  it("setRole refuses pending members", async () => {
    const w = await world();
    await expectCode(
      asUser(w.t, w.admin).mutation(api.members.setRole, { tenantId: w.tenant, membershipId: w.mPend, role: "admin" }),
      "CONFLICT",
    );
  });

  it("trusted lender toggles on the membership only, audited", async () => {
    const w = await world();
    await asUser(w.t, w.admin).mutation(api.members.setTrustedLender, { tenantId: w.tenant, membershipId: w.mMem, trusted: true });
    expect((await w.t.run((ctx) => ctx.db.get(w.mMem)))?.trustedLender).toBe(true);
    const a = await auditFor(w.t, "member.trusted_lender_changed");
    expect(a[0].metadata).toMatchObject({ from: false, to: true });
    await asUser(w.t, w.admin).mutation(api.members.setTrustedLender, { tenantId: w.tenant, membershipId: w.mMem, trusted: false });
    expect((await w.t.run((ctx) => ctx.db.get(w.mMem)))?.trustedLender).toBe(false);
    expect(await auditFor(w.t, "member.trusted_lender_changed")).toHaveLength(2);
  });
});

afterEach(() => vi.useRealTimers());

describe("members: bounded removal (A1.2)", () => {
  async function bulk() {
    vi.useFakeTimers();
    const w = await world();
    await seedBulkWork(w.t, w.tenant, w.mem.id, w.admin2.id, { tools: 120, requests: 120 });
    return w;
  }
  const settle = (w: Awaited<ReturnType<typeof world>>) => w.t.finishAllScheduledFunctions(vi.runAllTimers);

  it("remove succeeds at once with access revoked; the scheduled continuation finishes the rest", async () => {
    const w = await bulk();
    await asUser(w.t, w.admin).mutation(api.members.remove, { tenantId: w.tenant, membershipId: w.mMem });
    expect((await w.t.run((ctx) => ctx.db.get(w.mMem)))?.status).toBe("removed");
    await expectCode(asUser(w.t, w.mem).query(api.members.directory, { tenantId: w.tenant }), "NOT_FOUND");
    const now = await remainingWork(w.t, w.tenant, w.mem.id);
    expect(now.tools).toBe(70); // 50 withdrawn inline
    expect(now.pending).toBe(20); // 100 cancelled inline
    expect((await auditFor(w.t, "member.removed"))[0].metadata).toMatchObject({ toolsWithdrawn: 50, requestsCancelled: 100, continuation: true });
    await settle(w);
    expect(await remainingWork(w.t, w.tenant, w.mem.id)).toEqual({ tools: 0, pending: 0 });
  }, 30_000);

  it("leave behaves the same", async () => {
    const w = await bulk();
    await asUser(w.t, w.mem).mutation(api.members.leave, { tenantId: w.tenant });
    expect((await w.t.run((ctx) => ctx.db.get(w.mMem)))?.status).toBe("removed");
    expect((await remainingWork(w.t, w.tenant, w.mem.id)).tools).toBe(70);
    await settle(w);
    expect(await remainingWork(w.t, w.tenant, w.mem.id)).toEqual({ tools: 0, pending: 0 });
  }, 30_000);

  it("a member who rejoins before the continuation runs keeps their new listings", async () => {
    const w = await bulk();
    await asUser(w.t, w.admin).mutation(api.members.remove, { tenantId: w.tenant, membershipId: w.mMem });
    await w.t.run((ctx) => ctx.db.patch(w.mMem, { status: "active" }));
    await settle(w);
    expect((await remainingWork(w.t, w.tenant, w.mem.id)).tools).toBe(70);
  });
});

describe("members: oversight is audited on removal (CC7.2)", () => {
  it("a platform admin removing a member writes metadata.oversight=true; a tenant admin writes false", async () => {
    const w = await world();
    const extra = await mkUser(w.t, "extra");
    const mExtra = await join(w.t, w.tenant, extra.id, "member");
    await asUser(w.t, w.root).mutation(api.platform.recordOversight, { tenantId: w.tenant });
    await asUser(w.t, w.root).mutation(api.members.remove, { tenantId: w.tenant, membershipId: w.mMem });
    await asUser(w.t, w.admin).mutation(api.members.remove, { tenantId: w.tenant, membershipId: mExtra });
    const rows = await auditFor(w.t, "member.removed.admin");
    expect(rows.find((r) => r.targetId === w.mMem)?.metadata).toMatchObject({ oversight: true });
    expect(rows.find((r) => r.targetId === mExtra)?.metadata).toMatchObject({ oversight: false });
  });

  it("removed-by-admin members need approval to rejoin (flag recorded by remove)", async () => {
    const w = await world();
    await asUser(w.t, w.admin).mutation(api.members.remove, { tenantId: w.tenant, membershipId: w.mMem });
    expect((await w.t.run((ctx) => ctx.db.get(w.mMem)))?.removedByAdmin).toBe(true);
    const { token } = await asUser(w.t, w.admin).mutation(api.invites.create, { tenantId: w.tenant, ttlDays: 1, requiresApproval: false });
    expect((await asUser(w.t, w.mem).mutation(api.invites.redeem, { token })).status).toBe("pending");
  });
});

describe("members: remove and leave", () => {
  it("remove withdraws listings, cancels pending requests, revokes access immediately, audited", async () => {
    const w = await world();
    const toolId = await seedTool(w.t, w.tenant as never, w.mem.id as never);
    const otherOwner = w.admin2.id;
    const otherTool = await seedTool(w.t, w.tenant as never, otherOwner as never);
    const loanId = await w.t.run((raw) =>
      triggers.wrapDB(raw).db.insert("loans", {
        tenantId: w.tenant,
        toolId: otherTool as never,
        ownerId: otherOwner,
        borrowerId: w.mem.id,
        startDate: "2030-01-01",
        endDate: "2030-01-03",
        status: "pending",
        createdAt: 1,
      }),
    );
    await asUser(w.t, w.admin).mutation(api.members.remove, { tenantId: w.tenant, membershipId: w.mMem });
    expect((await w.t.run((ctx) => ctx.db.get(w.mMem)))?.status).toBe("removed");
    expect((await w.t.run((ctx) => ctx.db.get(toolId)))?.isActive).toBe(false);
    expect((await w.t.run((ctx) => ctx.db.get(loanId)))?.status).toBe("cancelled");
    await expectCode(asUser(w.t, w.mem).query(api.members.directory, { tenantId: w.tenant }), "NOT_FOUND");
    const a = await auditFor(w.t, "member.removed");
    expect(a[0]).toMatchObject({ actorId: w.admin.id, tenantId: w.tenant });
    expect(a[0].metadata).toMatchObject({ toolsWithdrawn: 1, requestsCancelled: 1, self: false });
    await expectCode(
      asUser(w.t, w.admin).mutation(api.members.remove, { tenantId: w.tenant, membershipId: w.mMem }),
      "NOT_FOUND",
    );
  });

  it("remove refuses to strand the neighbourhood without an admin, but allows it when empty", async () => {
    const w = await world();
    await asUser(w.t, w.admin).mutation(api.members.remove, { tenantId: w.tenant, membershipId: w.mAdmin2 });
    await expectCode(
      asUser(w.t, w.admin).mutation(api.members.remove, { tenantId: w.tenant, membershipId: w.mAdmin }),
      "CONFLICT",
    );
    // remove everyone else, then the sole admin may go
    await asUser(w.t, w.admin).mutation(api.members.remove, { tenantId: w.tenant, membershipId: w.mMem });
    await asUser(w.t, w.admin).mutation(api.members.remove, { tenantId: w.tenant, membershipId: w.mPend });
    await asUser(w.t, w.admin).mutation(api.members.remove, { tenantId: w.tenant, membershipId: w.mAdmin });
    expect((await w.t.run((ctx) => ctx.db.get(w.mAdmin)))?.status).toBe("removed");
  });

  it("leave: same effects as removal, last admin gets CONFLICT, oversight has nothing to leave", async () => {
    const w = await world();
    await asUser(w.t, w.root).mutation(api.platform.recordOversight, { tenantId: w.tenant });
    await asUser(w.t, w.mem).mutation(api.members.leave, { tenantId: w.tenant });
    expect((await w.t.run((ctx) => ctx.db.get(w.mMem)))?.status).toBe("removed");
    const a = await auditFor(w.t, "member.removed");
    expect(a[0].metadata).toMatchObject({ self: true });
    await asUser(w.t, w.admin2).mutation(api.members.leave, { tenantId: w.tenant });
    await expectCode(asUser(w.t, w.admin).mutation(api.members.leave, { tenantId: w.tenant }), "CONFLICT");
    await expectCode(asUser(w.t, w.root).mutation(api.members.leave, { tenantId: w.tenant }), "NOT_FOUND");
    await expectCode(asUser(w.t, w.outsider).mutation(api.members.leave, { tenantId: w.tenant }), "NOT_FOUND");
  });
});
