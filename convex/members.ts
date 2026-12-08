/** Owner: auth-roles (task 2.4). Specs: role-management, tenancy, admin-moderation (Trusted Lender). */
import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./lib/functions";
import { conflict, notFound } from "./lib/errors";
import { requireMember, requireTenantAdmin } from "./lib/auth";
import { writeAudit } from "./lib/audit";
import { withdrawMember } from "./lib/helpers";
import { hasOtherActiveMembers, isLastActiveAdmin, withdrawBatch } from "./model/membership";
import { internal } from "./_generated/api";
import { vDirectoryEntry, vMemberRow } from "./lib/views";
import { vMembershipStatus, vTenantRole } from "./lib/validators";

const LIST_MAX = 500;

type Status = "active" | "pending" | "removed";
const ALL_STATUSES: Status[] = ["active", "pending", "removed"];

/** Membership in this tenant or NOT_FOUND (foreign ids are indistinguishable from missing). */
async function loadMembership(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  membershipId: Id<"memberships">,
): Promise<Doc<"memberships">> {
  const membership = await ctx.db.get(membershipId);
  if (!membership || membership.tenantId !== tenantId) throw notFound("Member");
  return membership;
}

/** Tenant admin / platform admin. No emails. */
export const list = query({
  args: { tenantId: v.id("tenants"), status: v.optional(vMembershipStatus) },
  returns: v.array(vMemberRow),
  handler: async (ctx, args) => {
    await requireTenantAdmin(ctx, args.tenantId);
    const statuses: Status[] = args.status ? [args.status] : ALL_STATUSES;
    const rows = [];
    for (const status of statuses) {
      const memberships = await ctx.db
        .query("memberships")
        .withIndex("by_tenant_status", (q) => q.eq("tenantId", args.tenantId).eq("status", status))
        .take(LIST_MAX);
      for (const m of memberships) {
        const user = await ctx.db.get(m.userId);
        if (!user) continue;
        rows.push({
          membershipId: m._id,
          userId: m.userId,
          firstName: user.firstName,
          role: m.role,
          trustedLender: m.trustedLender,
          status: m.status,
          joinedAt: m.joinedAt,
        });
      }
    }
    return rows;
  },
});

/** Any active member: first names of active members (to start a DM). Excludes caller. */
export const directory = query({
  args: { tenantId: v.id("tenants") },
  returns: v.array(vDirectoryEntry),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_tenant_status", (q) => q.eq("tenantId", args.tenantId).eq("status", "active"))
      .take(LIST_MAX);
    const rows = [];
    for (const m of memberships) {
      if (m.userId === viewer.user._id) continue;
      const user = await ctx.db.get(m.userId);
      if (user) rows.push({ userId: user._id, firstName: user.firstName });
    }
    return rows;
  },
});

export const approve = mutation({
  args: { tenantId: v.id("tenants"), membershipId: v.id("memberships") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireTenantAdmin(ctx, args.tenantId);
    const membership = await loadMembership(ctx, args.tenantId, args.membershipId);
    if (membership.status !== "pending") throw conflict("Only pending members can be approved");
    await ctx.db.patch("memberships", membership._id, { status: "active", removedByAdmin: undefined });
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: viewer.user._id,
      action: "member.approved",
      targetType: "membership",
      targetId: membership._id,
      metadata: { userId: membership.userId, from: "pending", to: "active", oversight: viewer.oversight },
    });
    return null;
  },
});

export const reject = mutation({
  args: { tenantId: v.id("tenants"), membershipId: v.id("memberships") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireTenantAdmin(ctx, args.tenantId);
    const membership = await loadMembership(ctx, args.tenantId, args.membershipId);
    if (membership.status !== "pending") throw conflict("Only pending members can be rejected");
    await ctx.db.patch("memberships", membership._id, { status: "removed", removedByAdmin: true });
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: viewer.user._id,
      action: "member.rejected",
      targetType: "membership",
      targetId: membership._id,
      metadata: { userId: membership.userId, from: "pending", to: "removed", oversight: viewer.oversight },
    });
    return null;
  },
});

/** Lock-out guard: CONFLICT if it would leave the tenant with active members but no admin. */
export const remove = mutation({
  args: { tenantId: v.id("tenants"), membershipId: v.id("memberships") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireTenantAdmin(ctx, args.tenantId);
    const membership = await loadMembership(ctx, args.tenantId, args.membershipId);
    if (membership.status === "removed") throw notFound("Member");
    if (
      (await isLastActiveAdmin(ctx, membership)) &&
      (await hasOtherActiveMembers(ctx, membership))
    ) {
      throw conflict("The neighbourhood must keep at least one admin");
    }
    const res = await withdrawMember(ctx, membership, viewer.user._id, { byAdmin: true });
    // The helper's own "member.removed" row cannot carry the oversight flag (frozen signature), so a
    // summary row records whether a platform admin acted in oversight (CC7.2).
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: viewer.user._id,
      action: "member.removed.admin",
      targetType: "membership",
      targetId: membership._id,
      metadata: {
        userId: membership.userId,
        oversight: viewer.oversight,
        toolsWithdrawn: res.toolsWithdrawn,
        requestsCancelled: res.requestsCancelled,
      },
    });
    return null;
  },
});

export const setRole = mutation({
  args: { tenantId: v.id("tenants"), membershipId: v.id("memberships"), role: vTenantRole },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireTenantAdmin(ctx, args.tenantId);
    const membership = await loadMembership(ctx, args.tenantId, args.membershipId);
    if (membership.status !== "active") throw conflict("Only active members can change role");
    if (membership.role === args.role) return null;
    if (args.role === "member" && (await isLastActiveAdmin(ctx, membership))) {
      // The demoted user stays an active member, so the tenant would have members but no admin.
      throw conflict("The neighbourhood must keep at least one admin");
    }
    await ctx.db.patch("memberships", membership._id, { role: args.role });
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: viewer.user._id,
      action: "member.role_changed",
      targetType: "membership",
      targetId: membership._id,
      metadata: { userId: membership.userId, from: membership.role, to: args.role, oversight: viewer.oversight },
    });
    return null;
  },
});

export const setTrustedLender = mutation({
  args: { tenantId: v.id("tenants"), membershipId: v.id("memberships"), trusted: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireTenantAdmin(ctx, args.tenantId);
    const membership = await loadMembership(ctx, args.tenantId, args.membershipId);
    if (membership.status !== "active") throw conflict("Only active members can be marked trusted");
    if (membership.trustedLender === args.trusted) return null;
    await ctx.db.patch("memberships", membership._id, { trustedLender: args.trusted });
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: viewer.user._id,
      action: "member.trusted_lender_changed",
      targetType: "membership",
      targetId: membership._id,
      metadata: {
        userId: membership.userId,
        from: membership.trustedLender,
        to: args.trusted,
        oversight: viewer.oversight,
      },
    });
    return null;
  },
});

/** Caller leaves. CONFLICT if they are the last admin. Same effects as removal. */
export const leave = mutation({
  args: { tenantId: v.id("tenants") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    // A platform admin in oversight has no membership to leave.
    if (!viewer.membership) throw notFound("Neighbourhood");
    if (await isLastActiveAdmin(ctx, viewer.membership)) {
      throw conflict("Hand over the admin role before leaving");
    }
    await withdrawMember(ctx, viewer.membership, viewer.user._id);
    return null;
  },
});

/**
 * Scheduled continuation of withdrawMember: finishes the bounded cleanup (50 listings, 100 requests
 * per run) for a member who is already removed, rescheduling itself until nothing remains. Stops if
 * the member has meanwhile rejoined, so a new membership's listings are never withdrawn.
 */
export const continueWithdrawal = internalMutation({
  args: { tenantId: v.id("tenants"), userId: v.id("users"), actorId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_tenant_user", (q) => q.eq("tenantId", args.tenantId).eq("userId", args.userId))
      .unique();
    if (!membership || membership.status !== "removed") return null;
    const { more } = await withdrawBatch(ctx, args.tenantId, args.userId, args.actorId);
    if (more) await ctx.scheduler.runAfter(0, internal.members.continueWithdrawal, args);
    return null;
  },
});
