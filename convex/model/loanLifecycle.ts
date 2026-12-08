/**
 * Owner: loans (task 5.2). Implementation of a FROZEN cross-module helper: the signature and doc
 * comment below must not change (callers in other agents' files depend on them). Import it via
 * convex/lib/helpers.ts. Must run inside a mutation built from convex/lib/functions.ts.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { writeAudit } from "../lib/audit";
import { enqueueLoanEvent, closeLoanThread } from "../lib/helpers";

/** Cancels every pending request made by `userId` in `tenantId` (loan.cancelled events, audit). */
export async function cancelPendingRequestsOf(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
  actorId: Id<"users">,
): Promise<number> {
  // by_tenant_borrower is the tenant-prefixed index; status is checked per row. The set is one
  // borrower's loans in one tenant and is streamed (not collected); patches happen afterwards.
  const pending: Doc<"loans">[] = [];
  for await (const loan of ctx.db
    .query("loans")
    .withIndex("by_tenant_borrower", (q) =>
      q.eq("tenantId", tenantId).eq("borrowerId", userId),
    )) {
    if (loan.status === "pending") pending.push(loan);
  }

  const now = Date.now();
  for (const loan of pending) {
    await ctx.db.patch("loans", loan._id, {
      status: "cancelled",
      decidedAt: now,
    });
    const updated: Doc<"loans"> = {
      ...loan,
      status: "cancelled",
      decidedAt: now,
    };
    await enqueueLoanEvent(ctx, {
      loan: updated,
      type: "loan.cancelled",
      actorId,
    });
    await closeLoanThread(ctx, loan._id);
    await writeAudit(ctx, {
      tenantId,
      actorId,
      action: "loan.cancelled",
      targetType: "loan",
      targetId: loan._id,
      metadata: {
        from: "pending",
        to: "cancelled",
        reason: "member_removed",
        toolId: loan.toolId,
      },
    });
  }
  return pending.length;
}
