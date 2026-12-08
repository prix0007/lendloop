/** Owner: tenancy (tasks 3.1, 3.3). Specs: tenancy, public-catalog. */
import { v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./lib/functions";
import { conflict, invalidInput, notFound } from "./lib/errors";
import { vMyMembership, vPublicTool, vTenantContext, type PublicTool } from "./lib/views";
import { requireMember, requirePlatformAdmin, requireUser } from "./lib/auth";
import { writeAudit } from "./lib/audit";
import { ensureChannel } from "./lib/helpers";
import { LIMITS } from "./lib/validators";
import { todayUtc } from "./lib/dates";

function normalizeName(raw: string): string {
  const name = raw.trim();
  if (name.length < LIMITS.tenantName.min || name.length > LIMITS.tenantName.max) {
    throw invalidInput("name", `Name must be ${LIMITS.tenantName.min}-${LIMITS.tenantName.max} characters`);
  }
  return name;
}

function isValidSlug(slug: string): boolean {
  return (
    slug.length >= LIMITS.tenantSlug.min &&
    slug.length <= LIMITS.tenantSlug.max &&
    LIMITS.tenantSlug.pattern.test(slug)
  );
}

/** A tool is public when active, not deleted and not lent out today (approved, unreturned, started). */
async function isAvailableToday(ctx: QueryCtx, tool: Doc<"tools">, today: string): Promise<boolean> {
  if (!tool.isActive || tool.deletedAt !== undefined) return false;
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tenant_tool_status", (q) =>
      q.eq("tenantId", tool.tenantId).eq("toolId", tool._id).eq("status", "approved"),
    )
    .take(100);
  return !approved.some((l) => l.returnedAt === undefined && l.startDate <= today);
}

/** Hard bounds so an anonymous request can never fan out unboundedly. */
const MAX_PUBLIC_TENANTS = 200;
const MAX_PUBLIC_TOOL_SCAN = 1000;

/** Anonymous. Available tools across tenants with publicCatalog on. EXACTLY {name, category}; ≤200. */
export const listPublicTools = query({
  args: {},
  returns: v.array(vPublicTool),
  handler: async (ctx) => {
    const today = todayUtc();
    const tenants = await ctx.db
      .query("tenants")
      .withIndex("by_publicCatalog", (q) => q.eq("publicCatalog", true))
      .take(MAX_PUBLIC_TENANTS);
    const out: PublicTool[] = [];
    let scanned = 0;
    for (const tenant of tenants) {
      if (out.length >= LIMITS.publicCatalogMax || scanned >= MAX_PUBLIC_TOOL_SCAN) break;
      for await (const tool of ctx.db
        .query("tools")
        .withIndex("by_tenant_active_category", (q) => q.eq("tenantId", tenant._id).eq("isActive", true))) {
        if (out.length >= LIMITS.publicCatalogMax || scanned >= MAX_PUBLIC_TOOL_SCAN) break;
        scanned++;
        if (await isAvailableToday(ctx, tool, today)) {
          out.push({ name: tool.name, category: tool.category });
        }
      }
    }
    return out;
  },
});

/** Anonymous. /n/<slug> public page. null when slug unknown OR publicCatalog off (indistinguishable). */
export const publicCatalog = query({
  args: { slug: v.string() },
  returns: v.union(v.object({ name: v.string(), tools: v.array(vPublicTool) }), v.null()),
  handler: async (ctx, { slug }) => {
    if (!isValidSlug(slug)) return null;
    const tenant = await ctx.db
      .query("tenants")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!tenant || !tenant.publicCatalog) return null;
    const today = todayUtc();
    const tools: PublicTool[] = [];
    let scanned = 0;
    for await (const tool of ctx.db
      .query("tools")
      .withIndex("by_tenant_active_category", (q) => q.eq("tenantId", tenant._id).eq("isActive", true))) {
      if (tools.length >= LIMITS.publicCatalogMax || scanned >= MAX_PUBLIC_TOOL_SCAN) break;
      scanned++;
      if (await isAvailableToday(ctx, tool, today)) {
        tools.push({ name: tool.name, category: tool.category });
      }
    }
    return { name: tenant.name, tools };
  },
});

/** Resolve slug for the app layout. null unless caller is an active member or platform admin. */
export const bySlug = query({
  args: { slug: v.string() },
  returns: v.union(vTenantContext, v.null()),
  handler: async (ctx, { slug }) => {
    // Per contract: null (never an error) for anonymous or not-yet-provisioned callers, so the
    // tenant gate renders "not found" instead of throwing while users.ensure is still running.
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user) return null;
    if (!isValidSlug(slug)) return null;
    const tenant = await ctx.db
      .query("tenants")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!tenant) return null;
    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_tenant_user", (q) => q.eq("tenantId", tenant._id).eq("userId", user._id))
      .unique();
    const active = membership && membership.status === "active" ? membership : null;
    if (!active && !user.platformAdmin) return null;
    return {
      _id: tenant._id,
      slug: tenant.slug,
      name: tenant.name,
      publicCatalog: tenant.publicCatalog,
      viewerRole: active ? active.role : null,
      oversight: active === null,
      trustedLender: active ? active.trustedLender : false,
    };
  },
});

/** Caller's memberships (active + pending) for the switcher. */
export const myMemberships = query({
  args: {},
  returns: v.array(vMyMembership),
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .take(200);
    const rows: Array<{
      tenantId: Id<"tenants">;
      slug: string;
      name: string;
      role: "admin" | "member";
      status: "active" | "pending" | "removed";
      trustedLender: boolean;
    }> = [];
    for (const m of memberships) {
      if (m.status === "removed") continue;
      const tenant = await ctx.db.get(m.tenantId);
      if (!tenant) continue;
      rows.push({
        tenantId: tenant._id,
        slug: tenant.slug,
        name: tenant.name,
        role: m.role,
        status: m.status,
        trustedLender: m.trustedLender,
      });
    }
    rows.sort((a, b) => a.name.localeCompare(b.name));
    return rows;
  },
});

/** Records the switch (users.lastTenantId). Requires active membership. */
export const setActiveTenant = mutation({
  args: { tenantId: v.id("tenants") },
  returns: v.null(),
  handler: async (ctx, { tenantId }) => {
    const viewer = await requireMember(ctx, tenantId);
    // Oversight (platform admin without a membership) has no membership to switch into.
    if (!viewer.membership) throw notFound("Neighbourhood");
    if (viewer.user.lastTenantId !== tenantId) {
      await ctx.db.patch("users", viewer.user._id, { lastTenantId: tenantId });
    }
    return null;
  },
});

/** Platform admin. Unique slug (CONFLICT), validated name. Creates the channel (ensureChannel). */
export const create = mutation({
  args: { slug: v.string(), name: v.string(), publicCatalog: v.optional(v.boolean()) },
  returns: v.id("tenants"),
  handler: async (ctx, args) => {
    const admin = await requirePlatformAdmin(ctx);
    const slug = args.slug.trim();
    if (!isValidSlug(slug)) {
      throw invalidInput(
        "slug",
        `Slug must be ${LIMITS.tenantSlug.min}-${LIMITS.tenantSlug.max} characters: lowercase letters, digits and hyphens`,
      );
    }
    const name = normalizeName(args.name);
    const existing = await ctx.db
      .query("tenants")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .first();
    if (existing) throw conflict("That slug is already in use");
    const publicCatalog = args.publicCatalog ?? true;
    const tenantId = await ctx.db.insert("tenants", { slug, name, publicCatalog, createdAt: Date.now() });
    await ensureChannel(ctx, tenantId);
    await writeAudit(ctx, {
      tenantId,
      actorId: admin._id,
      action: "tenant.created",
      targetType: "tenant",
      targetId: tenantId,
      metadata: { slug, publicCatalog },
    });
    return tenantId;
  },
});

export const rename = mutation({
  args: { tenantId: v.id("tenants"), name: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const admin = await requirePlatformAdmin(ctx);
    const name = normalizeName(args.name);
    const tenant = await ctx.db.get(args.tenantId);
    if (!tenant) throw notFound("Neighbourhood");
    if (tenant.name !== name) {
      await ctx.db.patch("tenants", tenant._id, { name });
      await writeAudit(ctx, {
        tenantId: tenant._id,
        actorId: admin._id,
        action: "tenant.renamed",
        targetType: "tenant",
        targetId: tenant._id,
        metadata: { from: tenant.name, to: name },
      });
    }
    return null;
  },
});

export const setPublicCatalog = mutation({
  args: { tenantId: v.id("tenants"), publicCatalog: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const admin = await requirePlatformAdmin(ctx);
    const tenant = await ctx.db.get(args.tenantId);
    if (!tenant) throw notFound("Neighbourhood");
    if (tenant.publicCatalog !== args.publicCatalog) {
      await ctx.db.patch("tenants", tenant._id, { publicCatalog: args.publicCatalog });
      await writeAudit(ctx, {
        tenantId: tenant._id,
        actorId: admin._id,
        action: "tenant.public_catalog_changed",
        targetType: "tenant",
        targetId: tenant._id,
        metadata: { from: tenant.publicCatalog, to: args.publicCatalog },
      });
    }
    return null;
  },
});
