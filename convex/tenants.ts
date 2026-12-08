/** Owner: tenancy (tasks 3.1, 3.3). Specs: tenancy, public-catalog. */
import { v } from "convex/values";
import { mutation, query } from "./lib/functions";
import { notImplementedAs } from "./lib/errors";
import { vMyMembership, vPublicTool, vTenantContext } from "./lib/views";

/** Anonymous. Available tools across tenants with publicCatalog on. EXACTLY {name, category}; ≤200. */
export const listPublicTools = query({
  args: {},
  returns: v.array(vPublicTool),
  handler: async () => notImplementedAs(v.array(vPublicTool), "tenants.listPublicTools"),
});

/** Anonymous. /n/<slug> public page. null when slug unknown OR publicCatalog off (indistinguishable). */
export const publicCatalog = query({
  args: { slug: v.string() },
  returns: v.union(v.object({ name: v.string(), tools: v.array(vPublicTool) }), v.null()),
  handler: async () => notImplementedAs(v.union(v.object({ name: v.string(), tools: v.array(vPublicTool) }), v.null()), "tenants.publicCatalog"),
});

/** Resolve slug for the app layout. null unless caller is an active member or platform admin. */
export const bySlug = query({
  args: { slug: v.string() },
  returns: v.union(vTenantContext, v.null()),
  handler: async () => notImplementedAs(v.union(vTenantContext, v.null()), "tenants.bySlug"),
});

/** Caller's memberships (active + pending) for the switcher. */
export const myMemberships = query({
  args: {},
  returns: v.array(vMyMembership),
  handler: async () => notImplementedAs(v.array(vMyMembership), "tenants.myMemberships"),
});

/** Records the switch (users.lastTenantId). Requires active membership. */
export const setActiveTenant = mutation({
  args: { tenantId: v.id("tenants") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "tenants.setActiveTenant"),
});

/** Platform admin. Unique slug (CONFLICT), validated name. Creates the channel (ensureChannel). */
export const create = mutation({
  args: { slug: v.string(), name: v.string(), publicCatalog: v.optional(v.boolean()) },
  returns: v.id("tenants"),
  handler: async () => notImplementedAs(v.id("tenants"), "tenants.create"),
});

export const rename = mutation({
  args: { tenantId: v.id("tenants"), name: v.string() },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "tenants.rename"),
});

export const setPublicCatalog = mutation({
  args: { tenantId: v.id("tenants"), publicCatalog: v.boolean() },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "tenants.setPublicCatalog"),
});
