/** Owner: tools (tasks 4.1–4.3). Spec: tool-listings. tenantId/ownerId never taken from args for ownership. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { mutation, query } from "./lib/functions";
import { requireMember, loadTool } from "./lib/auth";
import { writeAudit } from "./lib/audit";
import { conflict, forbidden, invalidInput, rateLimited } from "./lib/errors";
import { rateLimiter } from "./lib/rateLimits";
import { todayUtc } from "./lib/dates";
import { CATEGORIES, CONDITIONS, LIMITS, vCategory } from "./lib/validators";
import type { Availability } from "./lib/validators";
import { vToolCard, type ToolCard } from "./lib/views";
import { withdrawTool } from "./model/toolLifecycle";

/** Hard cap on one listing read (bounded reads, CONTRACTS §3.3). */
const LIST_CAP = 500;
/** At most one approved loan per tool is live at a time; a small cap is plenty. */
const APPROVED_CAP = 10;

type Fields = {
  name: string;
  category: Doc<"tools">["category"];
  condition: Doc<"tools">["condition"];
  description: string;
};
/** Raw create/update args: category and condition arrive as strings so an unknown value names its field. */
type RawFields = Omit<Fields, "category" | "condition"> & { category: string; condition: string };

/** Trims and validates the user-supplied fields against LIMITS. INVALID_INPUT names the field. */
function validateFields(args: RawFields): Fields {
  const category = CATEGORIES.find((c) => c === args.category);
  if (category === undefined) throw invalidInput("category", "Unknown category");
  const condition = CONDITIONS.find((c) => c === args.condition);
  if (condition === undefined) throw invalidInput("condition", "Unknown condition");
  const name = args.name.trim();
  const description = args.description.trim();
  if (name.length < LIMITS.toolName.min || name.length > LIMITS.toolName.max) {
    throw invalidInput("name", `Name must be ${LIMITS.toolName.min}-${LIMITS.toolName.max} characters`);
  }
  if (description.length < LIMITS.toolDescription.min || description.length > LIMITS.toolDescription.max) {
    throw invalidInput(
      "description",
      `Description must be ${LIMITS.toolDescription.min}-${LIMITS.toolDescription.max} characters`,
    );
  }
  return { name, category, condition, description };
}

async function toCards(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  tools: Doc<"tools">[],
  viewerId: Id<"users">,
): Promise<ToolCard[]> {
  const today = todayUtc();
  const owners = new Map<Id<"users">, { firstName: string; trusted: boolean }>();
  const cards: ToolCard[] = [];
  for (const tool of tools) {
    let owner = owners.get(tool.ownerId);
    if (!owner) {
      const user = await ctx.db.get("users", tool.ownerId);
      const membership = await ctx.db
        .query("memberships")
        .withIndex("by_tenant_user", (q) => q.eq("tenantId", tenantId).eq("userId", tool.ownerId))
        .unique();
      owner = {
        firstName: user?.firstName ?? "",
        trusted: membership?.status === "active" && membership.trustedLender,
      };
      owners.set(tool.ownerId, owner);
    }
    const approved = await ctx.db
      .query("loans")
      .withIndex("by_tenant_tool_status", (q) =>
        q.eq("tenantId", tenantId).eq("toolId", tool._id).eq("status", "approved"),
      )
      .take(APPROVED_CAP);
    let availability: Availability = "available";
    let onLoanUntil: string | null = null;
    for (const loan of approved) {
      if (loan.returnedAt !== undefined) continue;
      if (loan.endDate < today) {
        availability = "overdue";
        onLoanUntil = loan.endDate;
        break;
      }
      if (loan.startDate <= today) {
        availability = "on_loan";
        onLoanUntil = loan.endDate;
      }
    }
    cards.push({
      _id: tool._id,
      name: tool.name,
      category: tool.category,
      condition: tool.condition,
      description: tool.description,
      ownerFirstName: owner.firstName,
      ownerTrusted: owner.trusted,
      isMine: tool.ownerId === viewerId,
      availability,
      onLoanUntil,
    });
  }
  return cards;
}

/** Active listings in the tenant with availability; optional category filter. No emails. */
export const list = query({
  args: { tenantId: v.id("tenants"), category: v.optional(vCategory) },
  returns: v.array(vToolCard),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const category = args.category;
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_tenant_active_category", (q) =>
        category === undefined
          ? q.eq("tenantId", args.tenantId).eq("isActive", true)
          : q.eq("tenantId", args.tenantId).eq("isActive", true).eq("category", category),
      )
      .order("desc")
      .take(LIST_CAP);
    return toCards(
      ctx,
      args.tenantId,
      tools.filter((t) => t.deletedAt === undefined),
      viewer.user._id,
    );
  },
});

/** Caller's active listings in the tenant. */
export const listMine = query({
  args: { tenantId: v.id("tenants") },
  returns: v.array(vToolCard),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_tenant_owner", (q) => q.eq("tenantId", args.tenantId).eq("ownerId", viewer.user._id))
      .order("desc")
      .take(LIST_CAP);
    return toCards(
      ctx,
      args.tenantId,
      tools.filter((t) => t.isActive && t.deletedAt === undefined),
      viewer.user._id,
    );
  },
});

export const create = mutation({
  args: {
    tenantId: v.id("tenants"),
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
  },
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    // Listings belong to a real member; a platform admin in oversight cannot own one.
    if (!viewer.membership) throw forbidden();
    const fields = validateFields(args);
    const limit = await rateLimiter.limit(ctx, "toolCreate", { key: viewer.user._id });
    if (!limit.ok) throw rateLimited();
    // Bounded count of the member's active listings (index range read, at most cap rows).
    const active = await ctx.db
      .query("tools")
      .withIndex("by_tenant_owner_active", (q) =>
        q.eq("tenantId", args.tenantId).eq("ownerId", viewer.user._id).eq("isActive", true),
      )
      .take(LIMITS.maxActiveToolsPerMember);
    if (active.length >= LIMITS.maxActiveToolsPerMember) {
      throw conflict(`You can have at most ${LIMITS.maxActiveToolsPerMember} active listings`);
    }
    const now = Date.now();
    const toolId = await ctx.db.insert("tools", {
      tenantId: args.tenantId,
      ownerId: viewer.user._id,
      ...fields,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: viewer.user._id,
      action: "tool.created",
      targetType: "tool",
      targetId: toolId,
      metadata: { category: fields.category, condition: fields.condition },
    });
    return toolId;
  },
});

export const update = mutation({
  args: {
    tenantId: v.id("tenants"),
    toolId: v.id("tools"),
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const tool = await loadTool(ctx, args.tenantId, args.toolId, viewer, { requireOwner: true });
    const fields = validateFields(args);
    await ctx.db.patch("tools", tool._id, { ...fields, updatedAt: Date.now() });
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: viewer.user._id,
      action: "tool.updated",
      targetType: "tool",
      targetId: tool._id,
      metadata: {
        fromCategory: tool.category,
        toCategory: fields.category,
        fromCondition: tool.condition,
        toCondition: fields.condition,
      },
    });
    return null;
  },
});

/** Owner soft-delete via lib/helpers withdrawTool (CONFLICT while an approved loan is unreturned). */
export const remove = mutation({
  args: { tenantId: v.id("tenants"), toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const tool = await loadTool(ctx, args.tenantId, args.toolId, viewer, { requireOwner: true });
    await withdrawTool(ctx, tool, viewer.user._id);
    return null;
  },
});
