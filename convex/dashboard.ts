/** Owner: dashboard-backend (tasks 8.1–8.2). Spec: admin-dashboard; design D18. Counts only. */
import { v } from "convex/values";
import { internalMutation, query } from "./lib/functions";
import { notImplementedAs } from "./lib/errors";
import { vPlatformDashboard, vTenantDashboard } from "./lib/views";

export const tenant = query({
  args: { tenantId: v.id("tenants") },
  returns: vTenantDashboard,
  handler: async () => notImplementedAs(vTenantDashboard, "dashboard.tenant"),
});

export const platform = query({
  args: {},
  returns: vPlatformDashboard,
  handler: async () => notImplementedAs(vPlatformDashboard, "dashboard.platform"),
});

/** Operator repair: clears and re-inserts all aggregates from the tables (paginated by caller). */
export const rebuildCounters = internalMutation({
  args: { table: v.union(v.literal("loans"), v.literal("tools"), v.literal("memberships"), v.literal("outbox")) },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "dashboard.rebuildCounters"),
});
