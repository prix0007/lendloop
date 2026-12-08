import { expect } from "vitest";
import { makeT, type T } from "../harness";
import { triggers } from "../../../convex/lib/counters";
import type { Id } from "../../../convex/_generated/dataModel";
import { readAppError } from "../../../convex/lib/errors";

export type U = { id: Id<"users">; clerkId: string; email: string; firstName: string };
export { makeT };
export type { T };

export async function expectCode(p: Promise<unknown>, code: string) {
  let err: unknown;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  expect(err, `expected ${code}`).toBeDefined();
  expect(readAppError(err)?.code).toBe(code);
}

/** Inserts through triggers.wrapDB so aggregates stay in sync with later mutations. */
export async function mkUser(t: T, name: string, platformAdmin = false): Promise<U> {
  const clerkId = `clerk_${name}`;
  const email = `${name}@example.test`;
  const id = await t.run((raw) =>
    triggers.wrapDB(raw).db.insert("users", { clerkId, email, firstName: name, platformAdmin, createdAt: 1 }),
  );
  return { id, clerkId, email, firstName: name };
}

export const mkTenant = (t: T, slug: string) =>
  t.run((raw) =>
    triggers.wrapDB(raw).db.insert("tenants", { slug, name: slug, publicCatalog: false, createdAt: 1 }),
  );

export const join = (
  t: T,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
  role: "admin" | "member" = "member",
  status: "active" | "pending" | "removed" = "active",
) =>
  t.run((raw) =>
    triggers
      .wrapDB(raw)
      .db.insert("memberships", { tenantId, userId, role, trustedLender: false, status, joinedAt: 1 }),
  );

export const auditFor = (t: T, action: string) =>
  t.run(async (ctx) => (await ctx.db.query("auditLog").collect()).filter((a) => a.action === action));

/**
 * Seeds `tools` active listings owned by `ownerId` and `requests` pending requests made by
 * `ownerId` on a tool of `lenderId` (bulk, through the aggregate triggers).
 */
export async function seedBulkWork(
  t: T,
  tenantId: Id<"tenants">,
  ownerId: Id<"users">,
  lenderId: Id<"users">,
  counts: { tools: number; requests: number },
) {
  return t.run(async (raw) => {
    const db = triggers.wrapDB(raw).db;
    const mkTool = (owner: Id<"users">, i: number) =>
      db.insert("tools", {
        tenantId,
        ownerId: owner,
        name: `T${i}`,
        category: "other",
        condition: "good",
        description: "d",
        isActive: true,
        createdAt: 1,
        updatedAt: 1,
      });
    const toolIds: Id<"tools">[] = [];
    for (let i = 0; i < counts.tools; i++) toolIds.push(await mkTool(ownerId, i));
    const lenderTool = await mkTool(lenderId, 9999);
    const loanIds: Id<"loans">[] = [];
    for (let i = 0; i < counts.requests; i++) {
      loanIds.push(
        await db.insert("loans", {
          tenantId,
          toolId: lenderTool,
          ownerId: lenderId,
          borrowerId: ownerId,
          startDate: "2030-01-01",
          endDate: "2030-01-03",
          status: "pending",
          createdAt: 1,
        }),
      );
    }
    return { toolIds, loanIds };
  });
}

/** How many of the member's listings are still active and how many requests still pending. */
export async function remainingWork(t: T, tenantId: Id<"tenants">, userId: Id<"users">) {
  return t.run(async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_tenant_owner_active", (q) => q.eq("tenantId", tenantId).eq("ownerId", userId).eq("isActive", true))
      .collect();
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tenant_borrower_status", (q) => q.eq("tenantId", tenantId).eq("borrowerId", userId).eq("status", "pending"))
      .collect();
    return { tools: tools.length, pending: pending.length };
  });
}
