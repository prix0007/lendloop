/** Spec tool-listings + admin-moderation (removal): create/edit/remove/list/listMine, admin.removeListing. */
import { describe, expect, it } from "vitest";
import { api } from "../../../convex/_generated/api";
import { makeT, asUser, type T } from "../harness";
import { triggers } from "../../../convex/lib/counters";
import { todayUtc, addDays } from "../../../convex/lib/dates";
import { readAppError } from "../../../convex/lib/errors";
import type { Id } from "../../../convex/_generated/dataModel";

type U = { id: Id<"users">; clerkId: string; email: string; firstName: string };

async function seed(t: T) {
  return await t.run(async (raw) => {
    const ctx = triggers.wrapDB(raw);
    const now = Date.now();
    const mkUser = async (n: string, platformAdmin = false): Promise<U> => {
      const email = `${n}@secret.test`;
      const id = await ctx.db.insert("users", { clerkId: `c_${n}`, email, firstName: n, platformAdmin, createdAt: now });
      return { id, clerkId: `c_${n}`, email, firstName: n };
    };
    const owner = await mkUser("Olive");
    const other = await mkUser("Otto");
    const admin = await mkUser("Ada");
    const outsider = await mkUser("Out");
    const pa = await mkUser("Plat", true);
    const tenantA = await ctx.db.insert("tenants", { slug: "alpha", name: "Alpha", publicCatalog: false, createdAt: now });
    const tenantB = await ctx.db.insert("tenants", { slug: "beta", name: "Beta", publicCatalog: false, createdAt: now });
    const mem = (tenantId: Id<"tenants">, u: U, role: "member" | "admin", trustedLender = false) =>
      ctx.db.insert("memberships", { tenantId, userId: u.id, role, trustedLender, status: "active", joinedAt: now });
    await mem(tenantA, owner, "member", true);
    await mem(tenantA, other, "member");
    await mem(tenantA, admin, "admin");
    await mem(tenantB, owner, "member", false);
    return { owner, other, admin, outsider, pa, tenantA, tenantB };
  });
}
type S = Awaited<ReturnType<typeof seed>>;

const fields = { name: "Drill", category: "power_tools" as const, condition: "good" as const, description: "Cordless" };
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => readAppError(e)?.code ?? "other");

async function insertTool(t: T, tenantId: Id<"tenants">, ownerId: Id<"users">, extra: Record<string, unknown> = {}) {
  return await t.run((raw) =>
    triggers.wrapDB(raw).db.insert("tools", {
      tenantId,
      ownerId,
      name: "T",
      category: "garden",
      condition: "good",
      description: "d",
      isActive: true,
      createdAt: 1,
      updatedAt: 1,
      ...extra,
    }),
  );
}
async function insertLoan(
  t: T,
  s: S,
  toolId: Id<"tools">,
  status: "approved" | "pending" | "returned",
  startDate: string,
  endDate: string,
  extra: Record<string, unknown> = {},
) {
  return await t.run((raw) =>
    triggers.wrapDB(raw).db.insert("loans", {
      tenantId: s.tenantA,
      toolId,
      ownerId: s.owner.id,
      borrowerId: s.other.id,
      startDate,
      endDate,
      status,
      createdAt: 1,
      ...extra,
    }),
  );
}

describe("tools.create", () => {
  it("creates an active listing owned by the caller, audited", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await asUser(t, s.owner).mutation(api.tools.create, { tenantId: s.tenantA, ...fields, name: "  Drill  " });
    await t.run(async (ctx) => {
      const tool = (await ctx.db.get("tools", id))!;
      expect(tool).toMatchObject({ tenantId: s.tenantA, ownerId: s.owner.id, name: "Drill", isActive: true });
      const audit = await ctx.db.query("auditLog").collect();
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ action: "tool.created", targetId: id, actorId: s.owner.id });
    });
    const mine = await asUser(t, s.owner).query(api.tools.listMine, { tenantId: s.tenantA });
    expect(mine.map((m) => m._id)).toEqual([id]);
  });

  it("owner cannot be spoofed: an extra ownerId arg is rejected", async () => {
    const t = makeT();
    const s = await seed(t);
    await expect(
      asUser(t, s.owner).mutation(api.tools.create, { tenantId: s.tenantA, ...fields, ownerId: s.other.id } as never),
    ).rejects.toThrow();
    await t.run(async (ctx) => {
      expect(await ctx.db.query("tools").collect()).toHaveLength(0);
    });
  });

  it("rejects invalid fields with INVALID_INPUT and creates nothing", async () => {
    const t = makeT();
    const s = await seed(t);
    const u = asUser(t, s.owner);
    for (const bad of [{ name: "   " }, { name: "x".repeat(81) }, { description: "" }, { description: "x".repeat(501) }]) {
      expect(await code(u.mutation(api.tools.create, { tenantId: s.tenantA, ...fields, ...bad }))).toBe("INVALID_INPUT");
    }
    const fieldOf = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => readAppError(e));
    const badCat = await fieldOf(u.mutation(api.tools.create, { tenantId: s.tenantA, ...fields, category: "bogus" }));
    expect(badCat).toMatchObject({ code: "INVALID_INPUT", field: "category" });
    const badCond = await fieldOf(u.mutation(api.tools.create, { tenantId: s.tenantA, ...fields, condition: "mint" }));
    expect(badCond).toMatchObject({ code: "INVALID_INPUT", field: "condition" });
    expect(await fieldOf(u.mutation(api.tools.create, { tenantId: s.tenantA, ...fields, name: "  " }))).toMatchObject({ field: "name" });
    expect(await fieldOf(u.mutation(api.tools.create, { tenantId: s.tenantA, ...fields, description: "" }))).toMatchObject({ field: "description" });
    await t.run(async (ctx) => {
      expect(await ctx.db.query("tools").collect()).toHaveLength(0);
    });
  });

  it("creates past the hourly rate limit are RATE_LIMITED", async () => {
    const t = makeT();
    const s = await seed(t);
    const u = asUser(t, s.owner);
    for (let i = 0; i < 20; i++) await u.mutation(api.tools.create, { tenantId: s.tenantA, ...fields });
    expect(await code(u.mutation(api.tools.create, { tenantId: s.tenantA, ...fields }))).toBe("RATE_LIMITED");
  });

  it("creates at the active-listing cap are CONFLICT; inactive listings do not count", async () => {
    const t = makeT();
    const s = await seed(t);
    for (let i = 0; i < 100; i++) await insertTool(t, s.tenantA, s.owner.id);
    await insertTool(t, s.tenantA, s.owner.id, { isActive: false, deletedAt: 1 });
    const u = asUser(t, s.owner);
    expect(await code(u.mutation(api.tools.create, { tenantId: s.tenantA, ...fields }))).toBe("CONFLICT");
    // another neighbourhood has its own budget
    expect(await code(u.mutation(api.tools.create, { tenantId: s.tenantB, ...fields }))).toBe("ok");
  });

  it("non-members get NOT_FOUND; anonymous UNAUTHENTICATED; oversight admin FORBIDDEN", async () => {
    const t = makeT();
    const s = await seed(t);
    expect(await code(asUser(t, s.outsider).mutation(api.tools.create, { tenantId: s.tenantA, ...fields }))).toBe("NOT_FOUND");
    expect(await code(t.mutation(api.tools.create, { tenantId: s.tenantA, ...fields }))).toBe("UNAUTHENTICATED");
    expect(await code(asUser(t, s.pa).mutation(api.tools.create, { tenantId: s.tenantA, ...fields }))).toBe("FORBIDDEN");
  });

  it("listing is scoped to its neighbourhood", async () => {
    const t = makeT();
    const s = await seed(t);
    await asUser(t, s.owner).mutation(api.tools.create, { tenantId: s.tenantA, ...fields });
    const u = asUser(t, s.owner);
    expect(await u.query(api.tools.list, { tenantId: s.tenantB })).toHaveLength(0);
    expect(await u.query(api.tools.listMine, { tenantId: s.tenantB })).toHaveLength(0);
    expect(await u.query(api.tools.list, { tenantId: s.tenantA })).toHaveLength(1);
  });
});

describe("tools.update", () => {
  it("owner edits and it is audited", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await insertTool(t, s.tenantA, s.owner.id);
    await asUser(t, s.owner).mutation(api.tools.update, { tenantId: s.tenantA, toolId: id, ...fields, name: "New" });
    await t.run(async (ctx) => {
      expect(await ctx.db.get("tools", id)).toMatchObject({ name: "New", category: "power_tools" });
      expect((await ctx.db.query("auditLog").collect())[0]).toMatchObject({ action: "tool.updated" });
    });
  });

  it("non-owner (even admin) gets NOT_FOUND; invalid fields INVALID_INPUT; foreign tenant NOT_FOUND", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await insertTool(t, s.tenantA, s.owner.id);
    const args = { tenantId: s.tenantA, toolId: id, ...fields };
    expect(await code(asUser(t, s.other).mutation(api.tools.update, args))).toBe("NOT_FOUND");
    expect(await code(asUser(t, s.admin).mutation(api.tools.update, args))).toBe("NOT_FOUND");
    expect(await code(asUser(t, s.owner).mutation(api.tools.update, { ...args, name: "" }))).toBe("INVALID_INPUT");
    expect(await code(asUser(t, s.owner).mutation(api.tools.update, { ...args, tenantId: s.tenantB }))).toBe("NOT_FOUND");
  });
});

describe("tools.remove", () => {
  it("idle listing disappears from browse; past loans remain", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await insertTool(t, s.tenantA, s.owner.id);
    const past = await insertLoan(t, s, id, "returned", "2020-01-01", "2020-01-02", { returnedAt: 5 });
    await asUser(t, s.owner).mutation(api.tools.remove, { tenantId: s.tenantA, toolId: id });
    expect(await asUser(t, s.other).query(api.tools.list, { tenantId: s.tenantA })).toHaveLength(0);
    expect(await asUser(t, s.owner).query(api.tools.listMine, { tenantId: s.tenantA })).toHaveLength(0);
    await t.run(async (ctx) => {
      expect(await ctx.db.get("loans", past)).not.toBeNull();
    });
  });

  it("CONFLICT while an approved loan is unreturned; listing stays active", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await insertTool(t, s.tenantA, s.owner.id);
    await insertLoan(t, s, id, "approved", "2020-01-01", "2099-01-02");
    expect(await code(asUser(t, s.owner).mutation(api.tools.remove, { tenantId: s.tenantA, toolId: id }))).toBe("CONFLICT");
    await t.run(async (ctx) => {
      expect((await ctx.db.get("tools", id))!.isActive).toBe(true);
    });
  });

  it("declines pending requests and emits a loan.declined event for each", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await insertTool(t, s.tenantA, s.owner.id);
    const l1 = await insertLoan(t, s, id, "pending", "2030-01-01", "2030-01-03");
    const l2 = await insertLoan(t, s, id, "pending", "2030-02-01", "2030-02-03");
    await asUser(t, s.owner).mutation(api.tools.remove, { tenantId: s.tenantA, toolId: id });
    await t.run(async (ctx) => {
      for (const l of [l1, l2]) expect((await ctx.db.get("loans", l))!.status).toBe("declined");
      const out = await ctx.db.query("outbox").collect();
      expect(out.filter((o) => o.type === "loan.declined")).toHaveLength(2);
    });
  });

  it("non-owner and foreign-tenant callers get NOT_FOUND", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await insertTool(t, s.tenantA, s.owner.id);
    expect(await code(asUser(t, s.other).mutation(api.tools.remove, { tenantId: s.tenantA, toolId: id }))).toBe("NOT_FOUND");
    expect(await code(asUser(t, s.owner).mutation(api.tools.remove, { tenantId: s.tenantB, toolId: id }))).toBe("NOT_FOUND");
    await t.run(async (ctx) => {
      expect((await ctx.db.get("tools", id))!.isActive).toBe(true);
    });
  });
});

describe("tools.list / listMine", () => {
  it("reports availability statuses", async () => {
    const t = makeT();
    const s = await seed(t);
    const today = todayUtc();
    const idle = await insertTool(t, s.tenantA, s.owner.id, { name: "Idle" });
    const onLoan = await insertTool(t, s.tenantA, s.owner.id, { name: "OnLoan" });
    const overdue = await insertTool(t, s.tenantA, s.owner.id, { name: "Overdue" });
    const future = await insertTool(t, s.tenantA, s.owner.id, { name: "Future" });
    await insertLoan(t, s, onLoan, "approved", addDays(today, -1), addDays(today, 1));
    await insertLoan(t, s, overdue, "approved", addDays(today, -5), addDays(today, -1));
    await insertLoan(t, s, future, "approved", addDays(today, 3), addDays(today, 5));
    const rows = await asUser(t, s.other).query(api.tools.list, { tenantId: s.tenantA });
    const by = new Map(rows.map((r) => [r._id, r]));
    expect(by.get(idle)).toMatchObject({ availability: "available", onLoanUntil: null });
    expect(by.get(onLoan)).toMatchObject({ availability: "on_loan", onLoanUntil: addDays(today, 1) });
    expect(by.get(overdue)).toMatchObject({ availability: "overdue", onLoanUntil: addDays(today, -1) });
    expect(by.get(future)).toMatchObject({ availability: "available" });
  });

  it("returned approved loans do not mark a tool on loan", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await insertTool(t, s.tenantA, s.owner.id);
    const today = todayUtc();
    await insertLoan(t, s, id, "approved", addDays(today, -3), addDays(today, 3), { returnedAt: 9 });
    const rows = await asUser(t, s.other).query(api.tools.list, { tenantId: s.tenantA });
    expect(rows[0].availability).toBe("available");
  });

  it("Trusted Lender is per membership and does not carry across neighbourhoods", async () => {
    const t = makeT();
    const s = await seed(t);
    await insertTool(t, s.tenantA, s.owner.id);
    await insertTool(t, s.tenantB, s.owner.id);
    const a = await asUser(t, s.owner).query(api.tools.list, { tenantId: s.tenantA });
    const b = await asUser(t, s.owner).query(api.tools.list, { tenantId: s.tenantB });
    expect(a[0].ownerTrusted).toBe(true);
    expect(b[0].ownerTrusted).toBe(false);
  });

  it("no email key or value appears; owner first name and isMine are set", async () => {
    const t = makeT();
    const s = await seed(t);
    await insertTool(t, s.tenantA, s.owner.id);
    const rows = await asUser(t, s.other).query(api.tools.list, { tenantId: s.tenantA });
    expect(rows[0]).toMatchObject({ ownerFirstName: "Olive", isMine: false });
    const json = JSON.stringify(rows);
    expect(json).not.toContain("@");
    expect(json.toLowerCase()).not.toContain("email");
    const mine = await asUser(t, s.owner).query(api.tools.list, { tenantId: s.tenantA });
    expect(mine[0].isMine).toBe(true);
  });

  it("filters by category and hides inactive/deleted tools", async () => {
    const t = makeT();
    const s = await seed(t);
    const g = await insertTool(t, s.tenantA, s.owner.id, { category: "garden" });
    await insertTool(t, s.tenantA, s.owner.id, { category: "kitchen" });
    await insertTool(t, s.tenantA, s.owner.id, { category: "garden", isActive: false, deletedAt: 5 });
    const rows = await asUser(t, s.other).query(api.tools.list, { tenantId: s.tenantA, category: "garden" });
    expect(rows.map((r) => r._id)).toEqual([g]);
    expect(await asUser(t, s.other).query(api.tools.list, { tenantId: s.tenantA })).toHaveLength(2);
  });

  it("listMine shows only the caller's tools", async () => {
    const t = makeT();
    const s = await seed(t);
    const mine = await insertTool(t, s.tenantA, s.owner.id);
    await insertTool(t, s.tenantA, s.other.id);
    const rows = await asUser(t, s.owner).query(api.tools.listMine, { tenantId: s.tenantA });
    expect(rows.map((r) => r._id)).toEqual([mine]);
  });

  it("non-members get NOT_FOUND, anonymous gets UNAUTHENTICATED", async () => {
    const t = makeT();
    const s = await seed(t);
    expect(await code(asUser(t, s.outsider).query(api.tools.list, { tenantId: s.tenantA }))).toBe("NOT_FOUND");
    expect(await code(asUser(t, s.outsider).query(api.tools.listMine, { tenantId: s.tenantA }))).toBe("NOT_FOUND");
    expect(await code(t.query(api.tools.list, { tenantId: s.tenantA }))).toBe("UNAUTHENTICATED");
  });
});

describe("admin.removeListing", () => {
  it("admin removes with a reason: deactivated, recorded, audited, pending declined", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await insertTool(t, s.tenantA, s.owner.id);
    const loan = await insertLoan(t, s, id, "pending", "2030-01-01", "2030-01-03");
    await asUser(t, s.admin).mutation(api.admin.removeListing, { tenantId: s.tenantA, toolId: id, reason: " unsafe " });
    await t.run(async (ctx) => {
      expect(await ctx.db.get("tools", id)).toMatchObject({ isActive: false, removedBy: s.admin.id, removalReason: "unsafe" });
      expect((await ctx.db.get("loans", loan))!.status).toBe("declined");
      const audit = await ctx.db.query("auditLog").collect();
      expect(audit.map((a) => a.action)).toContain("tool.removed");
    });
    expect(await asUser(t, s.other).query(api.tools.list, { tenantId: s.tenantA })).toHaveLength(0);
  });

  it("missing/overlong reason is INVALID_INPUT and nothing changes", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await insertTool(t, s.tenantA, s.owner.id);
    for (const reason of ["", "   ", "x".repeat(201)]) {
      expect(
        await code(asUser(t, s.admin).mutation(api.admin.removeListing, { tenantId: s.tenantA, toolId: id, reason })),
      ).toBe("INVALID_INPUT");
    }
    await t.run(async (ctx) => {
      expect((await ctx.db.get("tools", id))!.isActive).toBe(true);
    });
  });

  it("members are FORBIDDEN, outsiders NOT_FOUND, foreign-tenant tool NOT_FOUND", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await insertTool(t, s.tenantA, s.owner.id);
    const args = { tenantId: s.tenantA, toolId: id, reason: "r" };
    expect(await code(asUser(t, s.other).mutation(api.admin.removeListing, args))).toBe("FORBIDDEN");
    expect(await code(asUser(t, s.outsider).mutation(api.admin.removeListing, args))).toBe("NOT_FOUND");
    const foreign = await insertTool(t, s.tenantB, s.owner.id);
    expect(await code(asUser(t, s.admin).mutation(api.admin.removeListing, { ...args, toolId: foreign }))).toBe("NOT_FOUND");
  });

  it("oversight removal records metadata.oversight=true on a summary audit row; a tenant admin records false", async () => {
    const t = makeT();
    const s = await seed(t);
    const a = await insertTool(t, s.tenantA, s.owner.id);
    const b = await insertTool(t, s.tenantA, s.owner.id);
    await asUser(t, s.pa).mutation(api.platform.recordOversight, { tenantId: s.tenantA });
    await asUser(t, s.pa).mutation(api.admin.removeListing, { tenantId: s.tenantA, toolId: a, reason: "policy" });
    await asUser(t, s.admin).mutation(api.admin.removeListing, { tenantId: s.tenantA, toolId: b, reason: "policy" });
    await t.run(async (ctx) => {
      const rows = (await ctx.db.query("auditLog").collect()).filter((r) => r.action === "tool.removed.admin");
      expect(rows.find((r) => r.targetId === a)?.metadata).toMatchObject({ oversight: true });
      expect(rows.find((r) => r.targetId === b)?.metadata).toMatchObject({ oversight: false });
    });
  });

  it("platform admin can remove in any neighbourhood", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await insertTool(t, s.tenantA, s.owner.id);
    await asUser(t, s.pa).mutation(api.platform.recordOversight, { tenantId: s.tenantA });
    await asUser(t, s.pa).mutation(api.admin.removeListing, { tenantId: s.tenantA, toolId: id, reason: "policy" });
    await t.run(async (ctx) => {
      expect((await ctx.db.get("tools", id))!.removedBy).toBe(s.pa.id);
    });
  });
});
