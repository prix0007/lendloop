/**
 * Owner: loans (task 5.2). Implementation of a FROZEN cross-module helper: the signature and doc
 * comment below must not change (callers in other agents' files depend on them). Import it via
 * convex/lib/helpers.ts. Must run inside a mutation built from convex/lib/functions.ts.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { writeAudit } from "../lib/audit";
import { enqueueLoanEvent, closeLoanThread } from "../lib/helpers";

/** Pending requests are cancelled in bounded batches (re-queried until none remain). */
const CANCEL_BATCH = 100;

/**
 * Cancels every pending request made by `userId` in `tenantId` (loan.cancelled events, audit).
 * Reads through by_tenant_borrower_status in batches. The optional `opts.limit` caps how many are
 * cancelled in this call (callers that must stay bounded re-run until it returns less than limit).
 */
export async function cancelPendingRequestsOf(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
  actorId: Id<"users">,
  opts?: { limit?: number },
): Promise<number> {
  const limit = opts?.limit ?? Number.POSITIVE_INFINITY;
  let total = 0;
  // Patched rows leave the "pending" index range, so each pass re-queries.
  for (;;) {
    const room = limit - total;
    if (room <= 0) break;
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tenant_borrower_status", (q) =>
        q.eq("tenantId", tenantId).eq("borrowerId", userId).eq("status", "pending"),
      )
      .take(Math.min(CANCEL_BATCH, room));
    if (pending.length === 0) break;
    await cancelBatch(ctx, tenantId, actorId, pending);
    total += pending.length;
  }
  return total;
}

async function cancelBatch(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  actorId: Id<"users">,
  pending: Doc<"loans">[],
): Promise<void> {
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
}
