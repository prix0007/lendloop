/** Shared seed helpers for integration-backend tests. All writes go through triggers.wrapDB (aggregates stay consistent). */
import type { T } from "../harness";
import { triggers } from "../../../convex/lib/counters";
import { enqueueLoanEvent } from "../../../convex/model/loanEvents";
import type { Id } from "../../../convex/_generated/dataModel";
import type { LoanEventType } from "../../../convex/lib/validators";

export const WEBHOOK_URL = "https://n8n.example.test/webhook/lendloop-loan-event";
export const OUT_SECRET = "outbound-secret-for-tests";
export const IN_SECRET = "inbound-secret-for-tests";

export type TenantSeed = Awaited<ReturnType<typeof seedTenant>>;

export async function seedTenant(
  t: T,
  opts: { slug?: string; name?: string; endDate?: string; status?: "pending" | "approved" | "returned" } = {},
) {
  const slug = opts.slug ?? "elm";
  return t.run(async (raw) => {
    const ctx = triggers.wrapDB(raw);
    const now = Date.now();
    const mk = (n: string, admin = false) =>
      ctx.db.insert("users", {
        clerkId: `c_${slug}_${n}`,
        email: `${n}-${slug}@example.com`,
        firstName: n,
        platformAdmin: admin,
        createdAt: now,
      });
    const owner = await mk("Olive");
    const borrower = await mk("Barry");
    const admin = await mk("Ada");
    const tenantId = await ctx.db.insert("tenants", { slug, name: opts.name ?? "Elm Street", publicCatalog: false, createdAt: now });
    for (const [userId, role] of [
      [owner, "member"],
      [borrower, "member"],
      [admin, "admin"],
    ] as const) {
      await ctx.db.insert("memberships", { tenantId, userId, role, trustedLender: false, status: "active", joinedAt: now });
    }
    const toolId = await ctx.db.insert("tools", {
      tenantId,
      ownerId: owner,
      name: "Drill",
      category: "power_tools",
      condition: "good",
      description: "d",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    const loanId = await ctx.db.insert("loans", {
      tenantId,
      toolId,
      ownerId: owner,
      borrowerId: borrower,
      startDate: "2030-01-01",
      endDate: opts.endDate ?? "2030-01-05",
      status: opts.status ?? "pending",
      createdAt: now,
    });
    return { owner, borrower, admin, tenantId, toolId, loanId, slug };
  });
}

export function asClerk(t: T, user: { clerkId: string }) {
  return t.withIdentity({ subject: user.clerkId });
}

export async function clerkOf(t: T, userId: Id<"users">) {
  return t.run(async (ctx) => (await ctx.db.get(userId))!);
}

export async function enqueue(t: T, s: { loanId: Id<"loans">; owner: Id<"users"> }, type: LoanEventType = "loan.approved") {
  return t.run(async (raw) => {
    const ctx = triggers.wrapDB(raw);
    const loan = (await ctx.db.get(s.loanId))!;
    return enqueueLoanEvent(ctx, { loan, type, actorId: s.owner });
  });
}
