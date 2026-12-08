/**
 * Owner: auth-roles (task 2.4). Implementation of a FROZEN cross-module helper: the signature and doc
 * comment below must not change (callers in other agents' files depend on them). Import it via
 * convex/lib/helpers.ts. Must run inside a mutation built from convex/lib/functions.ts.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { writeAudit } from "../lib/audit";
import { withdrawTool, cancelPendingRequestsOf } from "../lib/helpers";

/**
 * Removal/leave side effects (spec tenancy): withdraw ALL the member's active listings in the
 * tenant via withdrawTool(..., { force: true }), cancel their pending requests, leave approved
 * loans untouched, set membership.status = "removed". Caller enforces lock-out guards. Audited.
 */
export async function withdrawMember(
  ctx: MutationCtx,
  membership: Doc<"memberships">,
  actorId: Id<"users">,
): Promise<{ toolsWithdrawn: number; requestsCancelled: number }> {
  const { tenantId, userId } = membership;

  // Snapshot the member's active listings first (withdrawal mutates the rows we iterate).
  const activeTools: Doc<"tools">[] = [];
  for await (const tool of ctx.db
    .query("tools")
    .withIndex("by_tenant_owner", (q) =>
      q.eq("tenantId", tenantId).eq("ownerId", userId),
    )) {
    if (tool.isActive) activeTools.push(tool);
  }
  for (const tool of activeTools) {
    await withdrawTool(ctx, tool, actorId, { force: true });
  }

  const requestsCancelled = await cancelPendingRequestsOf(
    ctx,
    tenantId,
    userId,
    actorId,
  );

  const previousStatus = membership.status;
  await ctx.db.patch("memberships", membership._id, { status: "removed" });
  await writeAudit(ctx, {
    tenantId,
    actorId,
    action: "member.removed",
    targetType: "membership",
    targetId: membership._id,
    metadata: {
      userId,
      from: previousStatus,
      to: "removed",
      toolsWithdrawn: activeTools.length,
      requestsCancelled,
      self: actorId === userId,
    },
  });

  return { toolsWithdrawn: activeTools.length, requestsCancelled };
}
