/**
 * Neighbourhood requests (change add-neighbourhood-requests, spec neighbourhood-requests).
 * Any signed-in user may ask for a neighbourhood; only platform admins decide. A tenant exists only
 * after approval (design R1), created through model/tenantCreation.ts like tenants.create.
 */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./lib/functions";
import { conflict, invalidInput, notFound, rateLimited } from "./lib/errors";
import { requirePlatformAdmin, requireUser } from "./lib/auth";
import { writeAudit } from "./lib/audit";
import { rateLimiter } from "./lib/rateLimits";
import { LIMITS } from "./lib/validators";
import { vMyTenantRequest, vPendingTenantRequest } from "./lib/views";
import {
  createTenantRecord,
  normalizeTenantName,
  normalizeTenantSlug,
  tenantSlugTaken,
} from "./model/tenantCreation";

const MY_REQUESTS_MAX = 20;
const PENDING_LIST_MAX = 100;
/** The UI shows "99+" past 99, so 100 rows is enough for the count. */
const PENDING_COUNT_MAX = 100;

function optionalText(raw: string | undefined, max: number, field: string): string | undefined {
  const text = raw?.trim();
  if (!text) return undefined;
  if (text.length > max) throw invalidInput(field, `Must be at most ${max} characters`);
  return text;
}

async function slugHeldByPendingRequest(ctx: QueryCtx, slug: string): Promise<boolean> {
  const held = await ctx.db
    .query("tenantRequests")
    .withIndex("by_slug_status", (q) => q.eq("slug", slug).eq("status", "pending"))
    .first();
  return held !== null;
}

/** Loads a request that must still be pending; CONFLICT once decided (spec "Already decided"). */
async function loadPending(ctx: MutationCtx, requestId: Id<"tenantRequests">): Promise<Doc<"tenantRequests">> {
  const request = await ctx.db.get(requestId);
  if (!request) throw notFound("Request");
  if (request.status !== "pending") throw conflict("This request has already been decided");
  return request;
}

/** Signed-in user. One pending request per user, 3 per 24 h, slug free in tenants and pending requests. */
export const submit = mutation({
  args: { name: v.string(), slug: v.string(), reason: v.optional(v.string()) },
  returns: v.id("tenantRequests"),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const name = normalizeTenantName(args.name);
    const slug = normalizeTenantSlug(args.slug.toLowerCase());
    const reason = optionalText(args.reason, LIMITS.tenantRequestReason.max, "reason");

    const open = await ctx.db
      .query("tenantRequests")
      .withIndex("by_requester_status", (q) => q.eq("requesterId", user._id).eq("status", "pending"))
      .first();
    if (open) throw conflict("You already have a neighbourhood request waiting for review");
    if ((await tenantSlugTaken(ctx, slug)) || (await slugHeldByPendingRequest(ctx, slug))) {
      throw conflict("That address is already taken. Try another one");
    }
    const limit = await rateLimiter.limit(ctx, "tenantRequest", { key: user._id });
    if (!limit.ok) throw rateLimited();

    const requestId = await ctx.db.insert("tenantRequests", {
      requesterId: user._id,
      name,
      slug,
      ...(reason ? { reason } : {}),
      status: "pending",
      createdAt: Date.now(),
    });
    await writeAudit(ctx, {
      actorId: user._id,
      action: "tenant_request.submitted",
      targetType: "tenantRequest",
      targetId: requestId,
      metadata: { slug },
    });
    return requestId;
  },
});

/** Requester only; someone else's (or unknown) request is NOT_FOUND. */
export const withdraw = mutation({
  args: { requestId: v.id("tenantRequests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const request = await ctx.db.get(args.requestId);
    if (!request || request.requesterId !== user._id) throw notFound("Request");
    if (request.status !== "pending") throw conflict("This request has already been decided");
    await ctx.db.patch("tenantRequests", request._id, { status: "withdrawn", decidedAt: Date.now() });
    await writeAudit(ctx, {
      actorId: user._id,
      action: "tenant_request.withdrawn",
      targetType: "tenantRequest",
      targetId: request._id,
    });
    return null;
  },
});

/** The caller's own requests, newest first (≤20). */
export const listMine = query({
  args: {},
  returns: v.array(vMyTenantRequest),
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db
      .query("tenantRequests")
      .withIndex("by_requester_created", (q) => q.eq("requesterId", user._id))
      .order("desc")
      .take(MY_REQUESTS_MAX);
    return await Promise.all(
      rows.map(async (r) => {
        const tenant = r.tenantId ? await ctx.db.get(r.tenantId) : null;
        return {
          _id: r._id,
          name: r.name,
          slug: r.slug,
          status: r.status,
          createdAt: r.createdAt,
          ...(r.decidedAt !== undefined ? { decidedAt: r.decidedAt } : {}),
          ...(r.decisionReason ? { decisionReason: r.decisionReason } : {}),
          ...(tenant ? { tenantSlug: tenant.slug } : {}),
        };
      }),
    );
  },
});

/** Platform admin. Pending requests, oldest first (≤100), with the requester's first name and email. */
export const listPending = query({
  args: {},
  returns: v.array(vPendingTenantRequest),
  handler: async (ctx) => {
    await requirePlatformAdmin(ctx);
    const rows = await ctx.db
      .query("tenantRequests")
      .withIndex("by_status_created", (q) => q.eq("status", "pending"))
      .order("asc")
      .take(PENDING_LIST_MAX);
    return await Promise.all(
      rows.map(async (r) => {
        const requester = await ctx.db.get(r.requesterId);
        return {
          _id: r._id,
          name: r.name,
          slug: r.slug,
          ...(r.reason ? { reason: r.reason } : {}),
          createdAt: r.createdAt,
          requesterFirstName: requester?.firstName ?? "Unknown",
          requesterEmail: requester?.email ?? "",
        };
      }),
    );
  },
});

/** Platform admin. Pending count for the nav cue, capped at 100 ("99+"). */
export const pendingCount = query({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    await requirePlatformAdmin(ctx);
    const rows = await ctx.db
      .query("tenantRequests")
      .withIndex("by_status_created", (q) => q.eq("status", "pending"))
      .take(PENDING_COUNT_MAX);
    return rows.length;
  },
});

/**
 * Platform admin. One transaction: re-check the slug, create the tenant (private unless
 * publicCatalog), make the requester its active admin, mark the request approved; all audited.
 */
export const approve = mutation({
  args: { requestId: v.id("tenantRequests"), publicCatalog: v.optional(v.boolean()) },
  returns: v.id("tenants"),
  handler: async (ctx, args) => {
    const admin = await requirePlatformAdmin(ctx);
    const request = await loadPending(ctx, args.requestId);
    const requester = await ctx.db.get(request.requesterId);
    if (!requester || requester.clerkId.startsWith("deleted:")) {
      throw conflict("The person who asked for this neighbourhood no longer has an account");
    }
    const tenantId = await createTenantRecord(ctx, {
      slug: request.slug,
      name: request.name,
      publicCatalog: args.publicCatalog ?? false,
      actorId: admin._id,
      source: "tenantRequests.approve",
    });
    const membershipId = await ctx.db.insert("memberships", {
      tenantId,
      userId: requester._id,
      role: "admin",
      trustedLender: false,
      status: "active",
      joinedAt: Date.now(),
    });
    await writeAudit(ctx, {
      tenantId,
      actorId: admin._id,
      action: "member.role_changed",
      targetType: "membership",
      targetId: membershipId,
      metadata: { userId: requester._id, from: null, to: "admin", source: "tenantRequests.approve" },
    });
    await ctx.db.patch("tenantRequests", request._id, {
      status: "approved",
      decidedAt: Date.now(),
      decidedBy: admin._id,
      tenantId,
    });
    await writeAudit(ctx, {
      tenantId,
      actorId: admin._id,
      action: "tenant_request.approved",
      targetType: "tenantRequest",
      targetId: request._id,
      metadata: { slug: request.slug },
    });
    return tenantId;
  },
});

/** Platform admin. Optional reason (≤200) is shown to the requester. */
export const reject = mutation({
  args: { requestId: v.id("tenantRequests"), reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const admin = await requirePlatformAdmin(ctx);
    const request = await loadPending(ctx, args.requestId);
    const decisionReason = optionalText(args.reason, LIMITS.tenantRequestDecisionReason.max, "reason");
    await ctx.db.patch("tenantRequests", request._id, {
      status: "rejected",
      decidedAt: Date.now(),
      decidedBy: admin._id,
      ...(decisionReason ? { decisionReason } : {}),
    });
    await writeAudit(ctx, {
      actorId: admin._id,
      action: "tenant_request.rejected",
      targetType: "tenantRequest",
      targetId: request._id,
      metadata: { slug: request.slug },
    });
    return null;
  },
});
