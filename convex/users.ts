/** Owner: auth-roles (task 2.2). Spec: access-control "User record provisioning". */
import { v } from "convex/values";
import { internalMutation, mutation, query } from "./lib/functions";
import { notImplementedAs } from "./lib/errors";
import { vMe } from "./lib/views";

/** Current user, or null when signed in but not yet provisioned (UI then calls ensure). */
export const me = query({
  args: {},
  returns: v.union(vMe, v.null()),
  handler: async () => notImplementedAs(v.union(vMe, v.null()), "users.me"),
});

/** Lazy upsert from the JWT identity (email, first name). Never touches platformAdmin. */
export const ensure = mutation({
  args: {},
  returns: v.id("users"),
  handler: async () => notImplementedAs(v.id("users"), "users.ensure"),
});

/** Called by the Svix-verified /clerk-webhook for user.created / user.updated. */
export const upsertFromClerk = internalMutation({
  args: { clerkId: v.string(), email: v.string(), firstName: v.string() },
  returns: v.id("users"),
  handler: async () => notImplementedAs(v.id("users"), "users.upsertFromClerk"),
});

/** user.deleted: withdraws every membership (lib/helpers withdrawMember) and anonymises the row. */
export const removeFromClerk = internalMutation({
  args: { clerkId: v.string() },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "users.removeFromClerk"),
});
