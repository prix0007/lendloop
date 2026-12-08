/** Owner: tenancy (task 3.2). Spec: tenancy "Invite links"; design D16. */
import { v } from "convex/values";
import { mutation, query } from "./lib/functions";
import { notImplementedAs } from "./lib/errors";
import { vInviteRow } from "./lib/views";

/** Tenant admin. Returns the plaintext token ONCE; only SHA-256(token) is stored. ttlDays 1..7. */
export const create = mutation({
  args: {
    tenantId: v.id("tenants"),
    ttlDays: v.number(),
    maxUses: v.optional(v.number()),
    requiresApproval: v.boolean(),
  },
  returns: v.object({ inviteId: v.id("invites"), token: v.string(), expiresAt: v.number() }),
  handler: async () => notImplementedAs(v.object({ inviteId: v.id("invites"), token: v.string(), expiresAt: v.number() }), "invites.create"),
});

export const revoke = mutation({
  args: { tenantId: v.id("tenants"), inviteId: v.id("invites") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "invites.revoke"),
});

export const list = query({
  args: { tenantId: v.id("tenants") },
  returns: v.array(vInviteRow),
  handler: async () => notImplementedAs(v.array(vInviteRow), "invites.list"),
});

/**
 * Signed-in user. Invalid/expired/revoked/used-up → NOT_FOUND "Invite not valid" (generic, no
 * tenant info). Rate limited (inviteRedeem). Already active member → "already_member", no use++.
 */
export const redeem = mutation({
  args: { token: v.string() },
  returns: v.object({
    status: v.union(v.literal("active"), v.literal("pending"), v.literal("already_member")),
    tenantSlug: v.string(),
  }),
  handler: async () => notImplementedAs(v.object({
    status: v.union(v.literal("active"), v.literal("pending"), v.literal("already_member")),
    tenantSlug: v.string(),
  }), "invites.redeem"),
});
