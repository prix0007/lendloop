/** Owner: tenancy (task 3.2). Spec: tenancy "Invite links"; design D16. */
import { v } from "convex/values";
import { mutation, query } from "./lib/functions";
import { invalidInput, notFound, rateLimited } from "./lib/errors";
import { vInviteRow } from "./lib/views";
import { requireTenantAdmin, requireUser } from "./lib/auth";
import { writeAudit } from "./lib/audit";
import { rateLimiter } from "./lib/rateLimits";
import { LIMITS } from "./lib/validators";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_INVITE_USES = 10_000;
const MAX_TOKEN_LENGTH = 128;
const LIST_LIMIT = 100;

const INVALID = { status: "invalid" as const, tenantSlug: "" };

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Tenant admin. Returns the plaintext token ONCE; only SHA-256(token) is stored. ttlDays 1..7. */
export const create = mutation({
  args: {
    tenantId: v.id("tenants"),
    ttlDays: v.number(),
    maxUses: v.optional(v.number()),
    requiresApproval: v.boolean(),
  },
  returns: v.object({ inviteId: v.id("invites"), token: v.string(), expiresAt: v.number() }),
  handler: async (ctx, args) => {
    const viewer = await requireTenantAdmin(ctx, args.tenantId);
    if (!Number.isInteger(args.ttlDays) || args.ttlDays < 1 || args.ttlDays > LIMITS.inviteMaxTtlDays) {
      throw invalidInput("ttlDays", `Expiry must be 1-${LIMITS.inviteMaxTtlDays} days`);
    }
    if (
      args.maxUses !== undefined &&
      (!Number.isInteger(args.maxUses) || args.maxUses < 1 || args.maxUses > MAX_INVITE_USES)
    ) {
      throw invalidInput("maxUses", `Max uses must be a whole number from 1 to ${MAX_INVITE_USES}`);
    }
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const token = toBase64Url(bytes);
    const tokenHash = await sha256Hex(token);
    const now = Date.now();
    const expiresAt = now + args.ttlDays * DAY_MS;
    const inviteId = await ctx.db.insert("invites", {
      tenantId: args.tenantId,
      tokenHash,
      expiresAt,
      ...(args.maxUses !== undefined ? { maxUses: args.maxUses } : {}),
      uses: 0,
      requiresApproval: args.requiresApproval,
      createdBy: viewer.user._id,
      createdAt: now,
    });
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: viewer.user._id,
      action: "invite.created",
      targetType: "invite",
      targetId: inviteId,
      metadata: {
        ttlDays: args.ttlDays,
        maxUses: args.maxUses ?? null,
        requiresApproval: args.requiresApproval,
        oversight: viewer.oversight,
      },
    });
    return { inviteId, token, expiresAt };
  },
});

export const revoke = mutation({
  args: { tenantId: v.id("tenants"), inviteId: v.id("invites") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireTenantAdmin(ctx, args.tenantId);
    const invite = await ctx.db.get(args.inviteId);
    if (!invite || invite.tenantId !== args.tenantId) throw notFound("Invite");
    if (invite.revokedAt === undefined) {
      await ctx.db.patch("invites", invite._id, { revokedAt: Date.now() });
      await writeAudit(ctx, {
        tenantId: args.tenantId,
        actorId: viewer.user._id,
        action: "invite.revoked",
        targetType: "invite",
        targetId: invite._id,
        metadata: { oversight: viewer.oversight },
      });
    }
    return null;
  },
});

export const list = query({
  args: { tenantId: v.id("tenants") },
  returns: v.array(vInviteRow),
  handler: async (ctx, args) => {
    await requireTenantAdmin(ctx, args.tenantId);
    const now = Date.now();
    const invites = await ctx.db
      .query("invites")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .order("desc")
      .take(LIST_LIMIT);
    return invites.map((i) => ({
      _id: i._id,
      expiresAt: i.expiresAt,
      maxUses: i.maxUses ?? null,
      uses: i.uses,
      requiresApproval: i.requiresApproval,
      revokedAt: i.revokedAt ?? null,
      createdAt: i.createdAt,
      active: i.revokedAt === undefined && i.expiresAt > now && (i.maxUses === undefined || i.uses < i.maxUses),
    }));
  },
});

/**
 * Signed-in user. Invalid/expired/revoked/used-up → { status: "invalid", tenantSlug: "" } (generic,
 * no tenant info; returned, not thrown, so the inviteRedeem limiter write commits and bad guesses
 * count). Rate limited (inviteRedeem; RATE_LIMITED throws). Already active member → "already_member",
 * no use++. A member removed/rejected by an admin always rejoins as "pending".
 */
export const redeem = mutation({
  args: { token: v.string() },
  returns: v.object({
    status: v.union(
      v.literal("active"),
      v.literal("pending"),
      v.literal("already_member"),
      v.literal("invalid"),
    ),
    tenantSlug: v.string(),
  }),
  handler: async (ctx, { token }) => {
    const user = await requireUser(ctx);
    const limit = await rateLimiter.limit(ctx, "inviteRedeem", { key: user._id });
    if (!limit.ok) throw rateLimited();

    if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) return INVALID;
    const tokenHash = await sha256Hex(token);
    const invite = await ctx.db
      .query("invites")
      .withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash))
      .unique();
    const now = Date.now();
    if (
      !invite ||
      invite.revokedAt !== undefined ||
      invite.expiresAt <= now ||
      (invite.maxUses !== undefined && invite.uses >= invite.maxUses)
    ) {
      return INVALID;
    }
    const tenant = await ctx.db.get(invite.tenantId);
    if (!tenant) return INVALID;

    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_tenant_user", (q) => q.eq("tenantId", tenant._id).eq("userId", user._id))
      .unique();
    if (existing?.status === "active") return { status: "already_member" as const, tenantSlug: tenant.slug };
    // Already awaiting approval: do not consume another use or flip the status.
    if (existing?.status === "pending") return { status: "pending" as const, tenantSlug: tenant.slug };

    // Removed/rejected by an admin: always back through approval, whatever the invite says.
    const removedByAdmin = existing?.removedByAdmin === true;
    const status = invite.requiresApproval || removedByAdmin ? ("pending" as const) : ("active" as const);
    let membershipId;
    if (existing) {
      // Previously removed: rejoin as a plain member (no carried-over role or trust).
      membershipId = existing._id;
      await ctx.db.patch("memberships", existing._id, {
        status,
        role: "member",
        trustedLender: false,
        joinedAt: now,
        // Stays set until an admin approves (members.approve clears it); cleared for self-leavers.
        removedByAdmin: removedByAdmin ? true : undefined,
      });
    } else {
      membershipId = await ctx.db.insert("memberships", {
        tenantId: tenant._id,
        userId: user._id,
        role: "member",
        trustedLender: false,
        status,
        joinedAt: now,
      });
    }
    await ctx.db.patch("invites", invite._id, { uses: invite.uses + 1 });
    if (status === "active") await ctx.db.patch("users", user._id, { lastTenantId: tenant._id });
    await writeAudit(ctx, {
      tenantId: tenant._id,
      actorId: user._id,
      action: "invite.redeemed",
      targetType: "invite",
      targetId: invite._id,
      metadata: { membershipId, status, rejoin: existing !== null, removedByAdmin },
    });
    return { status, tenantSlug: tenant.slug };
  },
});
