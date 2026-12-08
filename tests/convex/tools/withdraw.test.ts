/**
 * withdrawTool (spec tool-listings "Pending requests are declined when a listing is withdrawn",
 * admin-moderation removal) and withdrawMember (spec tenancy "Removing a member").
 * Blocks that reach the enqueueLoanEvent / closeLoanThread seams run only when the seams are
 * implemented (LENDLOOP_INTEGRATED=1).
 */
import { describe, expect, it } from "vitest";
import { makeT, type T } from "../harness";
import { triggers } from "../../../convex/lib/counters";
import { withdrawTool } from "../../../convex/model/toolLifecycle";
import { withdrawMember } from "../../../convex/model/membership";
import { readAppError } from "../../../convex/lib/errors";
import type { Id } from "../../../convex/_generated/dataModel";

const integrated = !!process.env.LENDLOOP_INTEGRATED;
type Ctx = Parameters<typeof withdrawTool>[0];
const run = <R,>(t: T, fn: (ctx: Ctx) => Promise<R>) => t.run(async (ctx) => fn(triggers.wrapDB(ctx) as Ctx));

async function seed(t: T) {
  return await t.run(async (raw) => {
    const ctx = triggers.wrapDB(raw);
    const now = Date.now();
    const mk = (n: string) =>
      ctx.db.insert("users", { clerkId: `c_${n}`, email: `${n}@x.test`, firstName: n, platformAdmin: false, createdAt: now });
    const owner = await mk("owner");
    const b1 = await mk("b1");
    const b2 = await mk("b2");
    const admin = await mk("admin");
    const tenantId = await ctx.db.insert("tenants", { slug: "alpha", name: "Alpha", publicCatalog: false, createdAt: now });
    const otherTenant = await ctx.db.insert("tenants", { slug: "beta", name: "Beta", publicCatalog: false, createdAt: now });
    const ownerMembership = await ctx.db.insert("memberships", {
      tenantId,
      userId: owner,
      role: "member",
      trustedLender: false,
      status: "active",
      joinedAt: now,
    });
    const tool = (tid: Id<"tenants">, name: string) =>
      ctx.db.insert("tools", {
        tenantId: tid,
        ownerId: owner,
        name,
        category: "hand_tools" as never,
        condition: "good" as never,
        description: "d",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
    const tool1 = await tool(tenantId, "Drill");
    const tool2 = await tool(tenantId, "Saw");
    const foreignTool = await tool(otherTenant, "Ladder");
    return { owner, b1, b2, admin, tenantId, otherTenant, ownerMembership, tool1, tool2, foreignTool };
  });
}

async function addLoan(
  t: T,
  s: { tenantId: Id<"tenants">; owner: Id<"users"> },
  toolId: Id<"tools">,
  borrowerId: Id<"users">,
  status: "pending" | "approved",
) {
  return await t.run((raw) =>
    triggers.wrapDB(raw).db.insert("loans", {
      tenantId: s.tenantId,
      toolId,
      ownerId: s.owner,
      borrowerId,
      startDate: "2030-01-01",
      endDate: "2030-01-05",
      status,
      createdAt: Date.now(),
    }),
  );
}

describe("withdrawTool (no seam reached)", () => {
  it("CONFLICT on an approved unreturned loan without force; nothing is written", async () => {
    const t = makeT();
    const s = await seed(t);
    await addLoan(t, s, s.tool1, s.b1, "approved");
    const pendingId = await addLoan(t, s, s.tool1, s.b2, "pending");
    const err = await run(t, async (ctx) => {
      const tool = (await ctx.db.get("tools", s.tool1))!;
      return withdrawTool(ctx, tool, s.owner).then(() => "ok", (e: unknown) => readAppError(e)?.code ?? "other");
    });
    expect(err).toBe("CONFLICT");
    await t.run(async (ctx) => {
      expect((await ctx.db.get("tools", s.tool1))!.isActive).toBe(true);
      expect((await ctx.db.get("loans", pendingId))!.status).toBe("pending");
      expect(await ctx.db.query("auditLog").collect()).toHaveLength(0);
    });
  });

  it("rejects an out-of-range removal reason (INVALID_INPUT) before writing", async () => {
    const t = makeT();
    const s = await seed(t);
    for (const reason of ["   ", "x".repeat(201)]) {
      const err = await run(t, async (ctx) => {
        const tool = (await ctx.db.get("tools", s.tool1))!;
        return withdrawTool(ctx, tool, s.admin, { removalReason: reason }).then(() => "ok", (e: unknown) => readAppError(e)?.code ?? "other");
      });
      expect(err).toBe("INVALID_INPUT");
    }
    await t.run(async (ctx) => {
      expect((await ctx.db.get("tools", s.tool1))!.isActive).toBe(true);
    });
  });

  it("withdraws a tool with no requests, audits it, and is idempotent", async () => {
    const t = makeT();
    const s = await seed(t);
    await run(t, async (ctx) => {
      const tool = (await ctx.db.get("tools", s.tool1))!;
      await withdrawTool(ctx, tool, s.owner);
      await withdrawTool(ctx, tool, s.owner);
    });
    await t.run(async (ctx) => {
      const tool = (await ctx.db.get("tools", s.tool1))!;
      expect(tool.isActive).toBe(false);
      expect(tool.deletedAt).toBeTypeOf("number");
      expect(tool.removedBy).toBeUndefined();
      const audit = await ctx.db.query("auditLog").collect();
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        action: "tool.withdrawn",
        targetType: "tool",
        targetId: s.tool1,
        actorId: s.owner,
        tenantId: s.tenantId,
      });
      expect(JSON.stringify(audit[0].metadata)).not.toContain("@");
    });
  });

  it("admin removal records removedBy/removalReason and audits tool.removed", async () => {
    const t = makeT();
    const s = await seed(t);
    await run(t, async (ctx) => {
      const tool = (await ctx.db.get("tools", s.tool2))!;
      await withdrawTool(ctx, tool, s.admin, { removalReason: "  unsafe  " });
    });
    await t.run(async (ctx) => {
      const tool = (await ctx.db.get("tools", s.tool2))!;
      expect(tool).toMatchObject({ isActive: false, removedBy: s.admin, removalReason: "unsafe" });
      const audit = await ctx.db.query("auditLog").collect();
      expect(audit[0]).toMatchObject({ action: "tool.removed", actorId: s.admin });
    });
  });

  it("NOT_FOUND when the tool's tenant doesn't match the stored row", async () => {
    const t = makeT();
    const s = await seed(t);
    const err = await run(t, async (ctx) => {
      const tool = (await ctx.db.get("tools", s.tool1))!;
      return withdrawTool(ctx, { ...tool, tenantId: s.otherTenant }, s.owner).then(() => "ok", (e: unknown) => readAppError(e)?.code ?? "other");
    });
    expect(err).toBe("NOT_FOUND");
  });

  it("does not touch another tenant's tool", async () => {
    const t = makeT();
    const s = await seed(t);
    await run(t, async (ctx) => withdrawTool(ctx, (await ctx.db.get("tools", s.tool1))!, s.owner));
    await t.run(async (ctx) => {
      expect((await ctx.db.get("tools", s.foreignTool))!.isActive).toBe(true);
    });
  });
});

describe.skipIf(!integrated)("withdrawTool (seams implemented)", () => {
  it("declines every pending request, writes events and audit, leaves other tools alone", async () => {
    const t = makeT();
    const s = await seed(t);
    const l1 = await addLoan(t, s, s.tool1, s.b1, "pending");
    const l2 = await addLoan(t, s, s.tool1, s.b2, "pending");
    const other = await addLoan(t, s, s.tool2, s.b1, "pending");
    await run(t, async (ctx) => withdrawTool(ctx, (await ctx.db.get("tools", s.tool1))!, s.owner));
    await t.run(async (ctx) => {
      for (const id of [l1, l2]) expect((await ctx.db.get("loans", id))!.status).toBe("declined");
      expect((await ctx.db.get("loans", other))!.status).toBe("pending");
      const outbox = await ctx.db.query("outbox").collect();
      expect(outbox.filter((o) => o.type === "loan.declined")).toHaveLength(2);
      const audit = await ctx.db.query("auditLog").collect();
      expect(audit.filter((a) => a.action === "loan.declined")).toHaveLength(2);
    });
  });

  it("force leaves an approved loan untouched but deactivates the listing", async () => {
    const t = makeT();
    const s = await seed(t);
    const approved = await addLoan(t, s, s.tool1, s.b1, "approved");
    const pending = await addLoan(t, s, s.tool1, s.b2, "pending");
    await run(t, async (ctx) => withdrawTool(ctx, (await ctx.db.get("tools", s.tool1))!, s.admin, { force: true }));
    await t.run(async (ctx) => {
      expect((await ctx.db.get("tools", s.tool1))!.isActive).toBe(false);
      expect((await ctx.db.get("loans", approved))!.status).toBe("approved");
      expect((await ctx.db.get("loans", pending))!.status).toBe("declined");
    });
  });
});

describe("withdrawMember (no seam reached)", () => {
  it("deactivates all listings (force, approved loan untouched) and removes the membership", async () => {
    const t = makeT();
    const s = await seed(t);
    const approved = await addLoan(t, s, s.tool1, s.b1, "approved");
    const res = await run(t, async (ctx) =>
      withdrawMember(ctx, (await ctx.db.get("memberships", s.ownerMembership))!, s.admin),
    );
    expect(res).toEqual({ toolsWithdrawn: 2, requestsCancelled: 0 });
    await t.run(async (ctx) => {
      expect((await ctx.db.get("memberships", s.ownerMembership))!.status).toBe("removed");
      expect((await ctx.db.get("tools", s.tool1))!.isActive).toBe(false);
      expect((await ctx.db.get("tools", s.tool2))!.isActive).toBe(false);
      expect((await ctx.db.get("tools", s.foreignTool))!.isActive).toBe(true);
      expect((await ctx.db.get("loans", approved))!.status).toBe("approved");
      const audit = await ctx.db.query("auditLog").collect();
      expect(audit.map((a) => a.action).sort()).toEqual(["member.removed", "tool.withdrawn", "tool.withdrawn"]);
    });
  });
});

describe.skipIf(!integrated)("withdrawMember (seams implemented)", () => {
  it("withdraws listings, cancels the member's own pending requests, removes the membership", async () => {
    const t = makeT();
    const s = await seed(t);
    const foreignOwnedTool = await t.run((raw) =>
      triggers.wrapDB(raw).db.insert("tools", {
        tenantId: s.tenantId,
        ownerId: s.b1,
        name: "Hammer",
        category: "hand_tools" as never,
        condition: "good" as never,
        description: "d",
        isActive: true,
        createdAt: 1,
        updatedAt: 1,
      }),
    );
    const mine = await t.run((raw) =>
      triggers.wrapDB(raw).db.insert("loans", {
        tenantId: s.tenantId,
        toolId: foreignOwnedTool,
        ownerId: s.b1,
        borrowerId: s.owner,
        startDate: "2030-01-01",
        endDate: "2030-01-02",
        status: "pending",
        createdAt: 1,
      }),
    );
    const incoming = await addLoan(t, s, s.tool1, s.b2, "pending");
    const res = await run(t, async (ctx) =>
      withdrawMember(ctx, (await ctx.db.get("memberships", s.ownerMembership))!, s.admin),
    );
    expect(res).toEqual({ toolsWithdrawn: 2, requestsCancelled: 1 });
    await t.run(async (ctx) => {
      expect((await ctx.db.get("loans", mine))!.status).toBe("cancelled");
      expect((await ctx.db.get("loans", incoming))!.status).toBe("declined");
      expect((await ctx.db.get("memberships", s.ownerMembership))!.status).toBe("removed");
    });
  });
});
