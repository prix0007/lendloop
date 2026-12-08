/** Owner: auth-roles (task 2.3). Spec: role-management (platform roles, bootstrap, guards). */
import { v } from "convex/values";
import { internalMutation, mutation, query } from "./lib/functions";
import { notImplementedAs } from "./lib/errors";
import { vPlatformTenantRow, vUserSearchRow } from "./lib/views";

export const listTenants = query({
  args: {},
  returns: v.array(vPlatformTenantRow),
  handler: async () => notImplementedAs(v.array(vPlatformTenantRow), "platform.listTenants"),
});

/** Email/first-name prefix search, ≤20 rows. Platform admin only (only DTO with email). */
export const searchUsers = query({
  args: { query: v.string() },
  returns: v.array(vUserSearchRow),
  handler: async () => notImplementedAs(v.array(vUserSearchRow), "platform.searchUsers"),
});

/** Grant/revoke platform admin. CONFLICT when revoking the last platform admin. Audited. */
export const setPlatformAdmin = mutation({
  args: { userId: v.id("users"), value: v.boolean() },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "platform.setPlatformAdmin"),
});

/** Creates/upgrades an active admin membership for userId in tenantId. Audited. */
export const assignTenantAdmin = mutation({
  args: { tenantId: v.id("tenants"), userId: v.id("users") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "platform.assignTenantAdmin"),
});

/** Audits a platform admin opening a tenant they are not a member of (see lib/auth.ts). */
export const recordOversight = mutation({
  args: { tenantId: v.id("tenants") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "platform.recordOversight"),
});

/** Operator CLI only: `npx convex run platform:bootstrap '{"email":"..."}'`. Allow-list PLATFORM_ADMIN_EMAILS. */
export const bootstrap = internalMutation({
  args: { email: v.string() },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "platform.bootstrap"),
});
