/** Owner: tools (tasks 4.1–4.3). Spec: tool-listings. tenantId/ownerId never taken from args for ownership. */
import { v } from "convex/values";
import { mutation, query } from "./lib/functions";
import { notImplementedAs } from "./lib/errors";
import { vCategory, vCondition } from "./lib/validators";
import { vToolCard } from "./lib/views";

/** Active listings in the tenant with availability; optional category filter. No emails. */
export const list = query({
  args: { tenantId: v.id("tenants"), category: v.optional(vCategory) },
  returns: v.array(vToolCard),
  handler: async () => notImplementedAs(v.array(vToolCard), "tools.list"),
});

/** Caller's active listings in the tenant. */
export const listMine = query({
  args: { tenantId: v.id("tenants") },
  returns: v.array(vToolCard),
  handler: async () => notImplementedAs(v.array(vToolCard), "tools.listMine"),
});

export const create = mutation({
  args: {
    tenantId: v.id("tenants"),
    name: v.string(),
    category: vCategory,
    condition: vCondition,
    description: v.string(),
  },
  returns: v.id("tools"),
  handler: async () => notImplementedAs(v.id("tools"), "tools.create"),
});

export const update = mutation({
  args: {
    tenantId: v.id("tenants"),
    toolId: v.id("tools"),
    name: v.string(),
    category: vCategory,
    condition: vCondition,
    description: v.string(),
  },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "tools.update"),
});

/** Owner soft-delete via lib/helpers withdrawTool (CONFLICT while an approved loan is unreturned). */
export const remove = mutation({
  args: { tenantId: v.id("tenants"), toolId: v.id("tools") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "tools.remove"),
});
