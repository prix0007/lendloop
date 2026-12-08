/**
 * Owner: auth-roles (task 2.4). Implementation of a FROZEN cross-module helper: the signature and doc
 * comment below must not change (callers in other agents' files depend on them). Import it via
 * convex/lib/helpers.ts. Must run inside a mutation built from convex/lib/functions.ts.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { writeAudit } from "../lib/audit";
import { withdrawTool, cancelPendingRequestsOf } from "../lib/helpers";

/** Listings withdrawn per transaction (inline on removal, then per continuation run). */
export const WITHDRAW_TOOLS_BATCH = 50;
/** Pending requests cancelled per transaction. */
export const CANCEL_REQUESTS_BATCH = 100;

/** True when `membership` is the only active admin of its tenant. */
export async function isLastActiveAdmin(ctx: MutationCtx, membership: Doc<"memberships">): Promise<boolean> {
  if (membership.role !== "admin" || membership.status !== "active") return false;
  const admins = await ctx.db
    .query("memberships")
    .withIndex("by_tenant_role_status", (q) =>
      q.eq("tenantId", membership.tenantId).eq("role", "admin").eq("status", "active"),
    )
    .take(2);
  return admins.every((a) => a._id === membership._id);
}

/** True when the tenant has at least one active member other than `membership`. */
export async function hasOtherActiveMembers(ctx: MutationCtx, membership: Doc<"memberships">): Promise<boolean> {
  const active = await ctx.db
    .query("memberships")
    .withIndex("by_tenant_status", (q) => q.eq("tenantId", membership.tenantId).eq("status", "active"))
    .take(2);
  return active.some((m) => m._id !== membership._id);
}

/**
 * One bounded cleanup pass for a departed member: withdraw up to WITHDRAW_TOOLS_BATCH active
 * listings and cancel up to CANCEL_REQUESTS_BATCH pending requests. `more` is true when work remains.
 */
export async function withdrawBatch(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
  actorId: Id<"users">,
): Promise<{ toolsWithdrawn: number; requestsCancelled: number; more: boolean }> {
  // Only active listings are read, so every withdrawn row leaves the range and the batch progresses.
  const tools = await ctx.db
    .query("tools")
    .withIndex("by_tenant_owner_active", (q) =>
      q.eq("tenantId", tenantId).eq("ownerId", userId).eq("isActive", true),
    )
    .take(WITHDRAW_TOOLS_BATCH);
  for (const tool of tools) {
    await withdrawTool(ctx, tool, actorId, { force: true });
  }
  const requestsCancelled = await cancelPendingRequestsOf(ctx, tenantId, userId, actorId, {
    limit: CANCEL_REQUESTS_BATCH,
  });
  const moreTools =
    (await ctx.db
      .query("tools")
      .withIndex("by_tenant_owner_active", (q) =>
        q.eq("tenantId", tenantId).eq("ownerId", userId).eq("isActive", true),
      )
      .first()) !== null;
  const moreRequests =
    (await ctx.db
      .query("loans")
      .withIndex("by_tenant_borrower_status", (q) =>
        q.eq("tenantId", tenantId).eq("borrowerId", userId).eq("status", "pending"),
      )
      .first()) !== null;
  return { toolsWithdrawn: tools.length, requestsCancelled, more: moreTools || moreRequests };
}

/**
 * Removal/leave side effects (spec tenancy): set membership.status = "removed" (access is revoked
 * at once), withdraw the member's active listings in the tenant via withdrawTool(..., { force: true })
 * and cancel their pending requests, leave approved loans untouched. The work is bounded per
 * transaction: at most 50 listings and 100 requests are handled inline; when more remain a scheduled
 * internal.members.continueWithdrawal finishes the rest in further bounded runs. The returned
 * counts are what was processed inline. Caller enforces lock-out guards. Audited.
 * `opts.byAdmin` marks a removal by an admin (the member then needs approval to rejoin).
 */
export async function withdrawMember(
  ctx: MutationCtx,
  membership: Doc<"memberships">,
  actorId: Id<"users">,
  opts?: { byAdmin?: boolean },
): Promise<{ toolsWithdrawn: number; requestsCancelled: number }> {
  const { tenantId, userId } = membership;

  const previousStatus = membership.status;
  await ctx.db.patch("memberships", membership._id, {
    status: "removed",
    ...(opts?.byAdmin ? { removedByAdmin: true } : {}),
  });

  const { toolsWithdrawn, requestsCancelled, more } = await withdrawBatch(ctx, tenantId, userId, actorId);
  if (more) {
    await ctx.scheduler.runAfter(0, internal.members.continueWithdrawal, { tenantId, userId, actorId });
  }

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
      toolsWithdrawn,
      requestsCancelled,
      continuation: more,
      self: actorId === userId,
    },
  });

  return { toolsWithdrawn, requestsCancelled };
}
