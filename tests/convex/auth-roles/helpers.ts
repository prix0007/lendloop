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
