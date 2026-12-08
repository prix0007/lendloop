/** Owner: auth-roles (task 2.3). Spec: role-management (platform roles, bootstrap, guards). */
import { v } from "convex/values";
import { internalMutation, mutation, query } from "./lib/functions";
import { conflict, forbidden, invalidInput, notFound } from "./lib/errors";
import { OVERSIGHT_GRANT_MS, requirePlatformAdmin } from "./lib/auth";
import { writeAudit } from "./lib/audit";
import { membershipsByStatus } from "./lib/counters";
import { ENV } from "./lib/contracts";
import { vPlatformTenantRow, vUserSearchRow } from "./lib/views";

const TENANT_LIST_MAX = 200;
const ADMIN_NAMES_MAX = 20;
const SEARCH_MAX_ROWS = 20;
const SEARCH_MAX_LEN = 100;

export const listTenants = query({
  args: {},
  returns: v.array(vPlatformTenantRow),
  handler: async (ctx) => {
    await requirePlatformAdmin(ctx);
    const tenants = await ctx.db.query("tenants").take(TENANT_LIST_MAX);
    const rows = [];
    for (const tenant of tenants) {
      const activeMembers = await membershipsByStatus.count(ctx, {
        namespace: tenant._id,
        bounds: { lower: { key: "active", inclusive: true }, upper: { key: "active", inclusive: true } },
      });
      const admins = await ctx.db
        .query("memberships")
        .withIndex("by_tenant_role_status", (q) =>
          q.eq("tenantId", tenant._id).eq("role", "admin").eq("status", "active"),
        )
        .take(ADMIN_NAMES_MAX);
      const adminFirstNames: string[] = [];
      for (const m of admins) {
        const u = await ctx.db.get(m.userId);
        if (u) adminFirstNames.push(u.firstName);
      }
      rows.push({
        _id: tenant._id,
        slug: tenant.slug,
        name: tenant.name,
        publicCatalog: tenant.publicCatalog,
        activeMembers,
        adminFirstNames,
      });
    }
    return rows;
  },
});

/**
 * Email prefix search, ≤20 rows. Platform admin only (only DTO with email).
 * Note: the schema has no first-name index, so first-name search is not supported without an
 * unbounded scan; reported as a contract issue.
 */
export const searchUsers = query({
  args: { query: v.string() },
  returns: v.array(vUserSearchRow),
  handler: async (ctx, args) => {
    await requirePlatformAdmin(ctx);
    const needle = args.query.trim().toLowerCase();
    if (needle.length > SEARCH_MAX_LEN) throw invalidInput("query", "Search is too long");
    if (needle.length === 0) return [];
    const users = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.gte("email", needle).lt("email", needle + "￿"))
      .take(SEARCH_MAX_ROWS);
    return users.map((u) => ({
      _id: u._id,
      email: u.email,
      firstName: u.firstName,
      platformAdmin: u.platformAdmin,
    }));
  },
});

/** Grant/revoke platform admin. CONFLICT when revoking the last platform admin. Audited. */
export const setPlatformAdmin = mutation({
  args: { userId: v.id("users"), value: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const actor = await requirePlatformAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) throw notFound("User");
    if (target.platformAdmin === args.value) return null;
    if (!args.value) {
      const admins = await ctx.db
        .query("users")
        .withIndex("by_platformAdmin", (q) => q.eq("platformAdmin", true))
        .take(2);
      if (admins.length <= 1) throw conflict("The platform must keep at least one admin");
    }
    await ctx.db.patch("users", target._id, { platformAdmin: args.value });
    await writeAudit(ctx, {
      actorId: actor._id,
      action: args.value ? "platform_admin.granted" : "platform_admin.revoked",
      targetType: "user",
      targetId: target._id,
      metadata: { from: !args.value, to: args.value },
    });
    return null;
  },
});

/** Creates/upgrades an active admin membership for userId in tenantId. Audited. */
export const assignTenantAdmin = mutation({
  args: { tenantId: v.id("tenants"), userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const actor = await requirePlatformAdmin(ctx);
    const tenant = await ctx.db.get(args.tenantId);
    if (!tenant) throw notFound("Neighbourhood");
    const target = await ctx.db.get(args.userId);
    if (!target) throw notFound("User");
    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_tenant_user", (q) => q.eq("tenantId", tenant._id).eq("userId", target._id))
      .unique();
    if (existing) {
      if (existing.role === "admin" && existing.status === "active") return null;
      await ctx.db.patch("memberships", existing._id, { role: "admin", status: "active" });
      await writeAudit(ctx, {
        tenantId: tenant._id,
        actorId: actor._id,
        action: "member.role_changed",
        targetType: "membership",
        targetId: existing._id,
        metadata: {
          userId: target._id,
          from: existing.role,
          to: "admin",
          statusFrom: existing.status,
          statusTo: "active",
          source: "platform.assignTenantAdmin",
        },
      });
      return null;
    }
    const membershipId = await ctx.db.insert("memberships", {
      tenantId: tenant._id,
      userId: target._id,
      role: "admin",
      trustedLender: false,
      status: "active",
      joinedAt: Date.now(),
    });
    await writeAudit(ctx, {
      tenantId: tenant._id,
      actorId: actor._id,
      action: "member.role_changed",
      targetType: "membership",
      targetId: membershipId,
      metadata: { userId: target._id, from: null, to: "admin", source: "platform.assignTenantAdmin" },
    });
    return null;
  },
});

/** Audits a platform admin opening a tenant they are not a member of (see lib/auth.ts). */
export const recordOversight = mutation({
  args: { tenantId: v.id("tenants") },
  returns: v.null(),
  handler: async (ctx, args) => {
    // Platform admins only (FORBIDDEN for everyone else); a no-op when the admin is also a member.
    // Deliberately not requireMember: that helper demands the very grant this mutation creates.
    const user = await requirePlatformAdmin(ctx);
    const tenant = await ctx.db.get(args.tenantId);
    if (!tenant) throw notFound("Neighbourhood");
    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_tenant_user", (q) => q.eq("tenantId", args.tenantId).eq("userId", user._id))
      .unique();
    if (membership && membership.status === "active") return null;

    const now = Date.now();
    const expiresAt = now + OVERSIGHT_GRANT_MS;
    const grant = await ctx.db
      .query("oversightGrants")
      .withIndex("by_user_tenant", (q) => q.eq("userId", user._id).eq("tenantId", args.tenantId))
      .unique();
    // One audit row per oversight session: a renewal while the grant is still valid is not re-audited.
    const renewal = grant !== null && grant.expiresAt > now;
    if (grant) await ctx.db.patch("oversightGrants", grant._id, { expiresAt });
    else await ctx.db.insert("oversightGrants", { userId: user._id, tenantId: args.tenantId, expiresAt });
    if (renewal) return null;
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: user._id,
      action: "oversight.accessed",
      targetType: "tenant",
      targetId: args.tenantId,
    });
    return null;
  },
});

/** Operator CLI only: `npx convex run platform:bootstrap '{"email":"..."}'`. Allow-list PLATFORM_ADMIN_EMAILS. */
export const bootstrap = internalMutation({
  args: { email: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const email = args.email.trim().toLowerCase();
    const allowList = (process.env[ENV.platformAdminEmails] ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.length > 0);
    if (email.length === 0 || !allowList.includes(email)) {
      throw forbidden("Email is not on the platform admin allow-list");
    }
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first();
    if (!user) throw notFound("User");
    if (user.platformAdmin) return null;
    await ctx.db.patch("users", user._id, { platformAdmin: true });
    await writeAudit(ctx, {
      action: "platform_admin.granted",
      targetType: "user",
      targetId: user._id,
      metadata: { from: false, to: true, source: "bootstrap" },
    });
    return null;
  },
});
