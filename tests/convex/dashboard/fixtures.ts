/** Shared fixtures for dashboard tests. Writes go through triggers.wrapDB so aggregates stay in step. */
import type { T } from "../harness";
import { triggers } from "../../../convex/lib/counters";
import type { Id } from "../../../convex/_generated/dataModel";

export const DAY = 24 * 60 * 60 * 1000;

export type Person = { id: Id<"users">; clerkId: string; email: string; firstName: string };

export async function mkUser(t: T, n: string, platformAdmin = false): Promise<Person> {
  const clerkId = `clerk_${n}`;
  const email = `${n}@example.test`;
  const id = await t.run((raw) =>
    triggers.wrapDB(raw).db.insert("users", { clerkId, email, firstName: n, platformAdmin, createdAt: Date.now() }),
  );
  return { id, clerkId, email, firstName: n };
}

export const mkTenant = (t: T, slug: string) =>
  t.run((raw) => triggers.wrapDB(raw).db.insert("tenants", { slug, name: `Tenant ${slug}`, publicCatalog: false, createdAt: Date.now() }));

export const mkMembership = (t: T, tenantId: Id<"tenants">, userId: Id<"users">, role: "admin" | "member", status: "active" | "pending" | "removed" = "active") =>
  t.run((raw) =>
    triggers.wrapDB(raw).db.insert("memberships", { tenantId, userId, role, trustedLender: false, status, joinedAt: Date.now() }),
  );

export const mkTool = (t: T, tenantId: Id<"tenants">, ownerId: Id<"users">, isActive = true) =>
  t.run((raw) =>
    triggers.wrapDB(raw).db.insert("tools", {
      tenantId,
      ownerId,
      name: "Drill",
      category: "power_tools" as never,
      condition: "good" as never,
      description: "d",
      isActive,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }),
  );

export type LoanSeed = {
  status?: "pending" | "approved" | "declined" | "cancelled" | "returned";
  startDate?: string;
  endDate?: string;
  createdAt?: number;
  returnedAt?: number;
};

export const mkLoan = (t: T, tenantId: Id<"tenants">, toolId: Id<"tools">, ownerId: Id<"users">, borrowerId: Id<"users">, o: LoanSeed = {}) =>
  t.run((raw) =>
    triggers.wrapDB(raw).db.insert("loans", {
      tenantId,
      toolId,
      ownerId,
      borrowerId,
      startDate: o.startDate ?? "2020-01-01",
      endDate: o.endDate ?? "2020-01-02",
      status: o.status ?? "pending",
      createdAt: o.createdAt ?? Date.now(),
      ...(o.returnedAt !== undefined ? { returnedAt: o.returnedAt } : {}),
    }),
  );

export const mkOutbox = (t: T, tenantId: Id<"tenants">, loanId: Id<"loans">, n: number, status: "pending" | "delivered" | "failed") =>
  t.run((raw) =>
    triggers.wrapDB(raw).db.insert("outbox", {
      tenantId,
      eventId: `evt_${tenantId}_${n}`,
      type: "loan.requested" as never,
      loanId,
      payload: {},
      status,
      attempts: 0,
      nextAttemptAt: Date.now(),
      createdAt: Date.now(),
    }),
  );

export const mkEvent = (
  t: T,
  tenantId: Id<"tenants"> | undefined,
  kind: "reminder" | "workflow_error" | "notification" | "delivery",
  key: string,
  status: "sent" | "failed" = "sent",
  createdAt = Date.now(),
) =>
  t.run((raw) =>
    triggers.wrapDB(raw).db.insert("automationEvents", {
      ...(tenantId ? { tenantId } : {}),
      idempotencyKey: key,
      kind,
      status,
      createdAt,
      updatedAt: createdAt,
    }),
  );

/** Full recount straight from the tables for a tenant. */
export async function recount(t: T, tenantId: Id<"tenants">) {
  return await t.run(async (ctx) => {
    const loans = await ctx.db.query("loans").withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId)).collect();
    const tools = await ctx.db.query("tools").withIndex("by_tenant_owner", (q) => q.eq("tenantId", tenantId)).collect();
    const members = await ctx.db.query("memberships").withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId)).collect();
    const outbox = await ctx.db.query("outbox").withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId)).collect();
    const by = <X extends { status: string }>(xs: X[], s: string) => xs.filter((x) => x.status === s).length;
    return {
      loans: Object.fromEntries(["pending", "approved", "returned", "declined", "cancelled"].map((s) => [s, by(loans, s)])),
      activeTools: tools.filter((x) => x.isActive).length,
      activeMembers: by(members, "active"),
      pendingMembers: by(members, "pending"),
      failedOutbox: by(outbox, "failed"),
    };
  });
}
