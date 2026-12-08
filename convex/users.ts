/** Owner: auth-roles (task 2.2). Spec: access-control "User record provisioning". */
import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./lib/functions";
import { unauthenticated } from "./lib/errors";
import { writeAudit } from "./lib/audit";
import { withdrawMember } from "./lib/helpers";
import { vMe } from "./lib/views";

const MAX_EMAIL = 254;
const MAX_FIRST_NAME = 80;
const FALLBACK_FIRST_NAME = "Neighbour";
const MEMBERSHIP_BATCH = 200;

function cleanFirstName(raw: string | undefined | null): string {
  const trimmed = (raw ?? "").trim().slice(0, MAX_FIRST_NAME);
  return trimmed.length > 0 ? trimmed : FALLBACK_FIRST_NAME;
}

function cleanEmail(raw: string | undefined | null): string {
  return (raw ?? "").trim().toLowerCase().slice(0, MAX_EMAIL);
}

/**
 * Insert-or-update by clerkId. Only email and firstName are ever written on update; the
 * platformAdmin flag and memberships are never touched (spec access-control).
 */
async function upsertUser(
  ctx: MutationCtx,
  clerkId: string,
  emailRaw: string,
  firstNameRaw: string,
): Promise<Id<"users">> {
  const email = cleanEmail(emailRaw);
  const firstName = cleanFirstName(firstNameRaw);
  const existing = await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", clerkId))
    .unique();
  if (existing) {
    // An empty email from a partial payload must not wipe a known address.
    const nextEmail = email.length > 0 ? email : existing.email;
    if (existing.email !== nextEmail || existing.firstName !== firstName) {
      await ctx.db.patch("users", existing._id, { email: nextEmail, firstName });
    }
    return existing._id;
  }
  const id = await ctx.db.insert("users", {
    clerkId,
    email,
    firstName,
    platformAdmin: false,
    createdAt: Date.now(),
  });
  await writeAudit(ctx, {
    action: "user.created",
    targetType: "user",
    targetId: id,
    actorId: id,
  });
  return id;
}

/** Current user, or null when signed in but not yet provisioned (UI then calls ensure). */
export const me = query({
  args: {},
  returns: v.union(vMe, v.null()),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    // Optional auth: anonymous and not-yet-provisioned callers both get null (never an error).
    if (!identity || !identity.subject) return null;
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user) return null;
    let lastTenantSlug: string | null = null;
    if (user.lastTenantId) {
      const tenant = await ctx.db.get(user.lastTenantId);
      if (tenant) {
        // Only expose the slug if the user can still see that neighbourhood.
        const membership = await ctx.db
          .query("memberships")
          .withIndex("by_tenant_user", (q) => q.eq("tenantId", tenant._id).eq("userId", user._id))
          .unique();
        if ((membership && membership.status === "active") || user.platformAdmin) {
          lastTenantSlug = tenant.slug;
        }
      }
    }
    return {
      _id: user._id,
      firstName: user.firstName,
      email: user.email,
      platformAdmin: user.platformAdmin,
      lastTenantSlug,
    };
  },
});

/** Lazy upsert from the JWT identity (email, first name). Never touches platformAdmin. */
export const ensure = mutation({
  args: {},
  returns: v.id("users"),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity || !identity.subject) throw unauthenticated();
    const first =
      (typeof identity.givenName === "string" && identity.givenName) ||
      (typeof identity.name === "string" ? identity.name.split(" ")[0] : "") ||
      "";
    return await upsertUser(ctx, identity.subject, identity.email ?? "", first);
  },
});

/** Called by the Svix-verified /clerk-webhook for user.created / user.updated. */
export const upsertFromClerk = internalMutation({
  args: { clerkId: v.string(), email: v.string(), firstName: v.string() },
  returns: v.id("users"),
  handler: async (ctx, args) => upsertUser(ctx, args.clerkId, args.email, args.firstName),
});

/** user.deleted: withdraws every membership (lib/helpers withdrawMember) and anonymises the row. */
export const removeFromClerk = internalMutation({
  args: { clerkId: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", args.clerkId))
      .unique();
    if (!user) return null;

    // Withdraw in batches until no live membership remains (each pass flips rows to removed).
    for (;;) {
      const batch = await ctx.db
        .query("memberships")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .take(MEMBERSHIP_BATCH);
      const live = batch.filter((m) => m.status !== "removed");
      if (live.length === 0) break;
      for (const membership of live) {
        await withdrawMember(ctx, membership, user._id);
      }
    }

    await ctx.db.patch("users", user._id, {
      clerkId: `deleted:${user._id}`,
      email: `deleted-${user._id}@deleted.invalid`,
      firstName: "Deleted user",
      platformAdmin: false,
      lastTenantId: undefined,
    });
    await writeAudit(ctx, {
      action: "user.deleted",
      targetType: "user",
      targetId: user._id,
      metadata: { source: "clerk" },
    });
    return null;
  },
});
