/**
 * Owner: tools (task 4.2). Implementation of a FROZEN cross-module helper: the signature and doc
 * comment below must not change (callers in other agents' files depend on them). Import it via
 * convex/lib/helpers.ts. Must run inside a mutation built from convex/lib/functions.ts.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { writeAudit } from "../lib/audit";
import { conflict, invalidInput, notFound } from "../lib/errors";
import { LIMITS } from "../lib/validators";
import { enqueueLoanEvent, closeLoanThread } from "../lib/helpers";

/** Pending requests are declined in bounded batches; the loop ends when none remain. */
const DECLINE_BATCH = 100;

/**
 * Deactivates a listing (soft delete) and declines its pending requests (each → loan.declined
 * event + closeLoanThread). Throws CONFLICT if an approved, unreturned loan exists — unless
 * `opts.force` (member removal/leave: spec tenancy), in which case the listing is deactivated
 * anyway and the approved loan is left to be resolved normally.
 * `opts.removalReason` is set for admin removals (sets removedBy/removalReason). Audits each change.
 */
export async function withdrawTool(
  ctx: MutationCtx,
  tool: Doc<"tools">,
  actorId: Id<"users">,
  opts?: { removalReason?: string; force?: boolean },
): Promise<void> {
  // Never trust the (possibly stale) document handed in: re-read the authoritative row.
  const current = await ctx.db.get("tools", tool._id);
  if (!current || current.tenantId !== tool.tenantId) throw notFound("Tool");
  // Already withdrawn: nothing to do (idempotent).
  if (current.deletedAt !== undefined) return;

  const force = opts?.force === true;
  const removalReason =
    opts?.removalReason === undefined ? undefined : opts.removalReason.trim();
  if (removalReason !== undefined) {
    if (
      removalReason.length < LIMITS.removalReason.min ||
      removalReason.length > LIMITS.removalReason.max
    ) {
      throw invalidInput(
        "removalReason",
        `Reason must be ${LIMITS.removalReason.min}-${LIMITS.removalReason.max} characters`,
      );
    }
  }

  // Guard first, before any write: an approved, unreturned loan blocks a plain withdrawal.
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tenant_tool_status", (q) =>
      q
        .eq("tenantId", current.tenantId)
        .eq("toolId", current._id)
        .eq("status", "approved"),
    )
    .first();
  if (approved && !force) {
    throw conflict(
      "This tool has an approved loan that hasn't been returned yet",
    );
  }

  const now = Date.now();
  await ctx.db.patch("tools", current._id, {
    isActive: false,
    deletedAt: now,
    updatedAt: now,
    ...(removalReason !== undefined
      ? { removedBy: actorId, removalReason }
      : {}),
  });

  // Decline every pending request (patched rows leave the "pending" index range, so re-query).
  let declined = 0;
  for (;;) {
    const batch = await ctx.db
      .query("loans")
      .withIndex("by_tenant_tool_status", (q) =>
        q
          .eq("tenantId", current.tenantId)
          .eq("toolId", current._id)
          .eq("status", "pending"),
      )
      .take(DECLINE_BATCH);
    if (batch.length === 0) break;
    for (const loan of batch) {
      await ctx.db.patch("loans", loan._id, {
        status: "declined",
        decidedAt: now,
      });
      const updated: Doc<"loans"> = {
        ...loan,
        status: "declined",
        decidedAt: now,
      };
      await enqueueLoanEvent(ctx, {
        loan: updated,
        type: "loan.declined",
        actorId,
      });
      await closeLoanThread(ctx, loan._id);
      await writeAudit(ctx, {
        tenantId: current.tenantId,
        actorId,
        action: "loan.declined",
        targetType: "loan",
        targetId: loan._id,
        metadata: {
          from: "pending",
          to: "declined",
          reason: "tool_withdrawn",
          toolId: current._id,
        },
      });
      declined++;
    }
  }

  await writeAudit(ctx, {
    tenantId: current.tenantId,
    actorId,
    action: removalReason !== undefined ? "tool.removed" : "tool.withdrawn",
    targetType: "tool",
    targetId: current._id,
    metadata: {
      declinedRequests: declined,
      approvedLoanLeftOpen: approved !== null,
      ...(removalReason !== undefined ? { removalReason } : {}),
    },
  });
}
