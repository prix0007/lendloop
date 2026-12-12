/** Owner: auth-roles (task 2.2). Spec: access-control "User record provisioning". */
import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./lib/functions";
import { unauthenticated } from "./lib/errors";
import { writeAudit } from "./lib/audit";
import { withdrawMember } from "./lib/helpers";
import { requireUser } from "./lib/auth";
import { hasOtherActiveMembers, isLastActiveAdmin } from "./model/membership";
import { keys } from "./lib/contracts";
import { vMe } from "./lib/views";

const MAX_EMAIL = 254;
const MAX_FIRST_NAME = 80;
const FALLBACK_FIRST_NAME = "Neighbour";
const MEMBERSHIP_BATCH = 200;
const OUTBOX_BATCH = 100;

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
): Promise<Id<"users"> | null> {
  // Tombstone: a late Clerk event (or ensure) for a deleted account must not recreate the user (P5).
  const deleted = await ctx.db
    .query("deletedClerkIds")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", clerkId))
    .first();
  if (deleted) return null;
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
      tourCompleted: user.tourCompletedAt !== undefined,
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
    const id = await upsertUser(ctx, identity.subject, identity.email ?? "", first);
    // A deleted account's still-valid token must not bring the user back.
    if (id === null) throw unauthenticated();
    return id;
  },
});

/**
 * Spec onboarding-tour: record that the caller finished or skipped the first-run tour.
 * Idempotent: the first completion time is kept. Not audited (no security relevance, no personal data).
 */
export const completeTour = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (user.tourCompletedAt === undefined) {
      await ctx.db.patch("users", user._id, { tourCompletedAt: Date.now() });
    }
    return null;
  },
});

/** Called by the Svix-verified /clerk-webhook for user.created / user.updated. */
export const upsertFromClerk = internalMutation({
  args: { clerkId: v.string(), email: v.string(), firstName: v.string() },
  returns: v.union(v.id("users"), v.null()),
  handler: async (ctx, args) => upsertUser(ctx, args.clerkId, args.email, args.firstName),
});

/**
 * user.deleted: tombstones the Clerk id (so late events cannot recreate the user), anonymises the
 * users row FIRST (the PII scrub never depends on how much cleanup there is), withdraws every
 * membership (lib/helpers withdrawMember: bounded, with scheduled continuation), scrubs the user's
 * personal data from outbox payloads, and audits admin lock-outs the deletion causes.
 * Lock-out is made visible, not blocked: governance.admin_orphaned / governance.platform_admin_orphaned.
 */
export const removeFromClerk = internalMutation({
  args: { clerkId: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const tombstone = await ctx.db
      .query("deletedClerkIds")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", args.clerkId))
      .first();
    if (!tombstone) await ctx.db.insert("deletedClerkIds", { clerkId: args.clerkId, deletedAt: Date.now() });

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", args.clerkId))
      .unique();
    if (!user) return null;

    // Sole platform admin: deletion leaves the platform without one. Audit it, do not block it.
    if (user.platformAdmin) {
      const admins = await ctx.db
        .query("users")
        .withIndex("by_platformAdmin", (q) => q.eq("platformAdmin", true))
        .take(2);
      if (admins.length <= 1) {
        await writeAudit(ctx, {
          action: "governance.platform_admin_orphaned",
          targetType: "user",
          targetId: user._id,
          metadata: { scope: "platform", userId: user._id, source: "clerk" },
        });
      }
    }

    await ctx.db.patch("users", user._id, {
      clerkId: `deleted:${user._id}`,
      email: `deleted-${user._id}@deleted.invalid`,
      firstName: "Deleted user",
      platformAdmin: false,
      lastTenantId: undefined,
    });

    // Withdraw live memberships (active, then pending) until none remain; each pass flips rows to removed.
    for (const status of ["active", "pending"] as const) {
      for (;;) {
        const batch = await ctx.db
          .query("memberships")
          .withIndex("by_user_status", (q) => q.eq("userId", user._id).eq("status", status))
          .take(MEMBERSHIP_BATCH);
        if (batch.length === 0) break;
        for (const membership of batch) {
          if ((await isLastActiveAdmin(ctx, membership)) && (await hasOtherActiveMembers(ctx, membership))) {
            await writeAudit(ctx, {
              tenantId: membership.tenantId,
              action: "governance.admin_orphaned",
              targetType: "tenant",
              targetId: membership.tenantId,
              metadata: { userId: user._id, source: "clerk" },
            });
          }
          await withdrawMember(ctx, membership, user._id);
        }
      }
    }

    await scrubOutboxFor(ctx, user._id);

    // Neighbourhood requests (spec neighbourhood-requests "Account deletion"): withdraw pending ones and
    // drop the free-text reason everywhere. Approved rows keep their tenant link. Bounded by the
    // per-user rate limit (3 per day); updates do not move rows within this index.
    for await (const request of ctx.db
      .query("tenantRequests")
      .withIndex("by_requester_created", (q) => q.eq("requesterId", user._id))) {
      if (request.status === "pending" || request.reason !== undefined) {
        await ctx.db.patch("tenantRequests", request._id, {
          reason: undefined,
          ...(request.status === "pending" ? { status: "withdrawn" as const, decidedAt: Date.now() } : {}),
        });
      }
    }

    await writeAudit(ctx, {
      action: "user.deleted",
      targetType: "user",
      targetId: user._id,
      metadata: { source: "clerk" },
    });
    return null;
  },
});

/**
 * Erases the deleted user's personal data from the outbox: rows addressed to them lose the
 * recipient email/name (pending ones become failed "recipient_deleted" and can never be re-queued);
 * rows they acted on lose the actor name.
 */
async function scrubOutboxFor(ctx: MutationCtx, userId: Id<"users">): Promise<void> {
  for (;;) {
    const rows = await ctx.db
      .query("outbox")
      .withIndex("by_recipient", (q) => q.eq("recipientId", userId))
      .take(OUTBOX_BATCH);
    if (rows.length === 0) break;
    for (const row of rows) {
      const payload = row.payload as { recipient?: unknown } | null;
      const scrubbed = { ...(payload ?? {}), recipient: { email: "", firstName: "" } };
      const wasPending = row.status === "pending";
      await ctx.db.patch("outbox", row._id, {
        // Leaves the by_recipient range, so the loop makes progress.
        recipientId: undefined,
        payload: scrubbed,
        ...(row.status === "delivered" ? {} : { status: "failed" as const, lastError: "recipient_deleted" }),
      });
      if (wasPending) {
        const mirror = await ctx.db
          .query("automationEvents")
          .withIndex("by_key", (q) => q.eq("idempotencyKey", keys.delivery(row.eventId)))
          .unique();
        if (mirror) {
          await ctx.db.patch("automationEvents", mirror._id, {
            status: "failed",
            detail: "recipient_deleted",
            updatedAt: Date.now(),
          });
        }
      }
    }
  }
  for (;;) {
    const rows = await ctx.db
      .query("outbox")
      .withIndex("by_actor", (q) => q.eq("actorId", userId))
      .take(OUTBOX_BATCH);
    if (rows.length === 0) break;
    for (const row of rows) {
      const payload = row.payload as Record<string, unknown> | null;
      await ctx.db.patch("outbox", row._id, {
        actorId: undefined,
        payload: { ...(payload ?? {}), actor: { firstName: "Deleted user" } },
      });
    }
  }
}
