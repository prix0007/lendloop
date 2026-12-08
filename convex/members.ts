/** Owner: auth-roles (task 2.4). Specs: role-management, tenancy, admin-moderation (Trusted Lender). */
import { v } from "convex/values";
import { mutation, query } from "./lib/functions";
import { notImplementedAs } from "./lib/errors";
import { vDirectoryEntry, vMemberRow } from "./lib/views";
import { vMembershipStatus, vTenantRole } from "./lib/validators";

/** Tenant admin / platform admin. No emails. */
export const list = query({
  args: { tenantId: v.id("tenants"), status: v.optional(vMembershipStatus) },
  returns: v.array(vMemberRow),
  handler: async () => notImplementedAs(v.array(vMemberRow), "members.list"),
});

/** Any active member: first names of active members (to start a DM). Excludes caller. */
export const directory = query({
  args: { tenantId: v.id("tenants") },
  returns: v.array(vDirectoryEntry),
  handler: async () => notImplementedAs(v.array(vDirectoryEntry), "members.directory"),
});

export const approve = mutation({
  args: { tenantId: v.id("tenants"), membershipId: v.id("memberships") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "members.approve"),
});

export const reject = mutation({
  args: { tenantId: v.id("tenants"), membershipId: v.id("memberships") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "members.reject"),
});

/** Lock-out guard: CONFLICT if it would leave the tenant with active members but no admin. */
export const remove = mutation({
  args: { tenantId: v.id("tenants"), membershipId: v.id("memberships") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "members.remove"),
});

export const setRole = mutation({
  args: { tenantId: v.id("tenants"), membershipId: v.id("memberships"), role: vTenantRole },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "members.setRole"),
});

export const setTrustedLender = mutation({
  args: { tenantId: v.id("tenants"), membershipId: v.id("memberships"), trusted: v.boolean() },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "members.setTrustedLender"),
});

/** Caller leaves. CONFLICT if they are the last admin. Same effects as removal. */
export const leave = mutation({
  args: { tenantId: v.id("tenants") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "members.leave"),
});
