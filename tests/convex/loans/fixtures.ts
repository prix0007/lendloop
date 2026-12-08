/** Shared fixtures for the loans suite. */
import type { T } from "../harness";
import { asUser } from "../harness";
import { triggers } from "../../../convex/lib/counters";
import { addDays, todayUtc } from "../../../convex/lib/dates";
import type { Id } from "../../../convex/_generated/dataModel";

export type U = { id: Id<"users">; clerkId: string; email: string; firstName: string };

export const day = (offset: number) => addDays(todayUtc(), offset);

export async function seed(t: T) {
  return await t.run(async (raw) => {
    const ctx = triggers.wrapDB(raw);
    const now = Date.now();
    const mk = async (n: string, platformAdmin = false): Promise<U> => {
      const email = `${n}@x.test`;
      const clerkId = `c_${n}`;
      const id = await ctx.db.insert("users", { clerkId, email, firstName: n, platformAdmin, createdAt: now });
      return { id, clerkId, email, firstName: n };
    };
    const owner = await mk("Owner");
    const borrower = await mk("Borrower");
    const other = await mk("Other");
    const outsider = await mk("Outsider");
    const admin = await mk("Admin");
    const platform = await mk("Platform", true);
    const tenantId = await ctx.db.insert("tenants", { slug: "alpha", name: "Alpha", publicCatalog: false, createdAt: now });
    const otherTenantId = await ctx.db.insert("tenants", { slug: "beta", name: "Beta", publicCatalog: false, createdAt: now });
    for (const tid of [tenantId, otherTenantId]) {
      await ctx.db.insert("oversightGrants", { userId: platform.id, tenantId: tid, expiresAt: now + 60 * 60 * 1000 });
    }
    const member = (u: U, role: "admin" | "member" = "member", tid = tenantId) =>
      ctx.db.insert("memberships", { tenantId: tid, userId: u.id, role, trustedLender: false, status: "active", joinedAt: now });
    await member(owner);
    await member(borrower);
    await member(other);
    await member(admin, "admin");
    await member(outsider, "member", otherTenantId);
    const tool = (name: string, tid = tenantId, active = true) =>
      ctx.db.insert("tools", {
        tenantId: tid,
        ownerId: owner.id,
        name,
        category: "hand_tools",
        condition: "good",
        description: "d",
        isActive: active,
        ...(active ? {} : { deletedAt: now }),
        createdAt: now,
        updatedAt: now,
      });
    const toolId = await tool("Drill");
    const inactiveToolId = await tool("Old saw", tenantId, false);
    const foreignToolId = await tool("Ladder", otherTenantId);
    return { owner, borrower, other, outsider, admin, platform, tenantId, otherTenantId, toolId, inactiveToolId, foreignToolId };
  });
}
export type S = Awaited<ReturnType<typeof seed>>;

export const as = (t: T, u: U) => asUser(t, u);

export function addLoan(
  t: T,
  s: S,
  o: Partial<{
    status: "pending" | "approved" | "declined" | "cancelled" | "returned";
    startDate: string;
    endDate: string;
    toolId: Id<"tools">;
    borrower: U;
    returnedAt: number;
    tenantId: Id<"tenants">;
  }> = {},
) {
  return t.run((raw) =>
    triggers.wrapDB(raw).db.insert("loans", {
      tenantId: o.tenantId ?? s.tenantId,
      toolId: o.toolId ?? s.toolId,
      ownerId: s.owner.id,
      borrowerId: (o.borrower ?? s.borrower).id,
      startDate: o.startDate ?? day(1),
      endDate: o.endDate ?? day(3),
      status: o.status ?? "pending",
      createdAt: Date.now(),
      ...(o.returnedAt !== undefined ? { returnedAt: o.returnedAt } : {}),
    }),
  );
}

export async function code(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    const data = (e as { data?: { code?: string } }).data;
    return data?.code ?? `RAW:${String((e as Error).message).slice(0, 120)}`;
  }
}
