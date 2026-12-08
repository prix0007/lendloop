/**
 * FROZEN CONTRACT (Wave 0) — signatures frozen; bodies implemented (task 2.1).
 * Single authorization choke point — design.md D2. EVERY public query/mutation calls one of
 * these first. Errors: missing/foreign/invisible → NOT_FOUND; insufficient role → FORBIDDEN;
 * no identity → UNAUTHENTICATED.
 *
 * Platform-admin oversight: requireMember/requireTenantAdmin let a platform admin through
 * with `oversight: true` and `membership: null`, but ONLY while a short-lived oversight grant
 * exists (created by the mutation `platform.recordOversight({ tenantId })`, which also writes the
 * "oversight.accessed" audit row; the tenant layout calls it first on every visit). Without a
 * valid grant the call is FORBIDDEN, so oversight reads cannot happen unaudited. Mutations
 * performed in oversight are additionally audited by the caller (metadata.oversight).
 */
/** How long one recordOversight call authorises oversight access to a tenant. */
export const OVERSIGHT_GRANT_MS = 60 * 60 * 1000;
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { forbidden, notFound, unauthenticated } from "./errors";

export type Ctx = QueryCtx | MutationCtx;

export type TenantViewer = {
  user: Doc<"users">;
  /** null only when `oversight` is true. */
  membership: Doc<"memberships"> | null;
  /** true when access is granted solely because the caller is a platform admin. */
  oversight: boolean;
  /** true for tenant admins and for platform admins (in oversight or as a member). */
  isTenantAdmin: boolean;
};

/** Resolves the Clerk identity to the users row. UNAUTHENTICATED if no identity or no row. */
export async function requireUser(ctx: Ctx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity || !identity.subject) throw unauthenticated();
  const user = await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();
  if (!user) throw unauthenticated();
  return user;
}

/** FORBIDDEN unless users.platformAdmin. */
export async function requirePlatformAdmin(ctx: Ctx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (!user.platformAdmin) throw forbidden();
  return user;
}

/** Active membership required (pending/removed → NOT_FOUND), or platform admin (oversight). */
export async function requireMember(ctx: Ctx, tenantId: Id<"tenants">): Promise<TenantViewer> {
  const user = await requireUser(ctx);
  const tenant = await ctx.db.get(tenantId);
  if (!tenant) throw notFound("Neighbourhood");
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_tenant_user", (q) => q.eq("tenantId", tenantId).eq("userId", user._id))
    .unique();
  if (membership && membership.status === "active") {
    return {
      user,
      membership,
      oversight: false,
      isTenantAdmin: membership.role === "admin" || user.platformAdmin,
    };
  }
  if (user.platformAdmin) {
    const grant = await ctx.db
      .query("oversightGrants")
      .withIndex("by_user_tenant", (q) => q.eq("userId", user._id).eq("tenantId", tenantId))
      .unique();
    if (!grant || grant.expiresAt <= Date.now()) throw forbidden();
    return { user, membership: null, oversight: true, isTenantAdmin: true };
  }
  throw notFound("Neighbourhood");
}

/** As requireMember, then FORBIDDEN unless membership.role === "admin" or platform admin. */
export async function requireTenantAdmin(ctx: Ctx, tenantId: Id<"tenants">): Promise<TenantViewer> {
  const viewer = await requireMember(ctx, tenantId);
  if (!viewer.isTenantAdmin) throw forbidden();
  return viewer;
}

/**
 * Loads a tool in `tenantId`. NOT_FOUND if missing, in another tenant, or (unless
 * opts.includeInactive) inactive. Pass `requireOwner` to also require viewer is the owner.
 */
export async function loadTool(
  ctx: Ctx,
  tenantId: Id<"tenants">,
  toolId: Id<"tools">,
  viewer: TenantViewer,
  opts?: { includeInactive?: boolean; requireOwner?: boolean },
): Promise<Doc<"tools">> {
  const tool = await ctx.db.get(toolId);
  if (!tool || tool.tenantId !== tenantId) throw notFound("Tool");
  if (!opts?.includeInactive && (!tool.isActive || tool.deletedAt !== undefined)) throw notFound("Tool");
  if (opts?.requireOwner && tool.ownerId !== viewer.user._id) throw notFound("Tool");
  return tool;
}

export type LoanRole = "owner" | "borrower" | "participant" | "participantOrAdmin";

/**
 * Loads a loan in `tenantId` and checks the viewer's relationship:
 * owner | borrower | participant (owner or borrower) | participantOrAdmin (also tenant/platform admin).
 * Any mismatch → NOT_FOUND (admins do NOT get owner/borrower powers).
 */
export async function loadLoanAs(
  ctx: Ctx,
  tenantId: Id<"tenants">,
  loanId: Id<"loans">,
  viewer: TenantViewer,
  as: LoanRole,
): Promise<Doc<"loans">> {
  const loan = await ctx.db.get(loanId);
  if (!loan || loan.tenantId !== tenantId) throw notFound("Loan");
  const uid = viewer.user._id;
  const isOwner = loan.ownerId === uid;
  const isBorrower = loan.borrowerId === uid;
  let allowed = false;
  if (as === "owner") allowed = isOwner;
  else if (as === "borrower") allowed = isBorrower;
  else if (as === "participant") allowed = isOwner || isBorrower;
  else if (as === "participantOrAdmin") allowed = isOwner || isBorrower || viewer.isTenantAdmin;
  if (!allowed) throw notFound("Loan");
  return loan;
}

export type ConversationAccess = "read" | "post" | "moderate";

/**
 * Loads a conversation in `tenantId` enforcing spec realtime-chat "Read and post access":
 * - loan: owner/borrower read+post; tenant/platform admin read+moderate
 * - channel: any active member read+post; admin moderate
 * - dm: the two participants read+post; admins read+moderate ONLY if a message in it is reported
 * Anything else → NOT_FOUND. ("post" does not check readOnly/blocks — chat.send does.)
 *
 * Admins (tenant or platform) also get "read" on channels and loan threads; a platform admin in
 * oversight is never a participant, so cannot "post". Members of a channel who are not admins
 * cannot "moderate" (→ NOT_FOUND).
 */
export async function loadConversationAs(
  ctx: Ctx,
  tenantId: Id<"tenants">,
  conversationId: Id<"conversations">,
  viewer: TenantViewer,
  access: ConversationAccess,
): Promise<Doc<"conversations">> {
  const conversation = await ctx.db.get(conversationId);
  if (!conversation || conversation.tenantId !== tenantId) throw notFound("Conversation");
  // Defence in depth: the viewer must have been resolved for this tenant.
  if (viewer.membership ? viewer.membership.tenantId !== tenantId : !viewer.oversight) {
    throw notFound("Conversation");
  }

  const uid = viewer.user._id;
  let isParticipant = false;
  // Whether an admin (tenant or platform) may see this conversation at all.
  let adminMayView = true;

  if (conversation.kind === "loan") {
    if (!conversation.loanId) throw notFound("Conversation");
    const loan = await ctx.db.get(conversation.loanId);
    if (!loan || loan.tenantId !== tenantId) throw notFound("Conversation");
    // Participation requires an active membership: a platform admin in oversight (or a removed
    // member who is a platform admin) never gets post access through an old loan.
    isParticipant = viewer.membership !== null && (loan.ownerId === uid || loan.borrowerId === uid);
  } else if (conversation.kind === "channel") {
    isParticipant = viewer.membership !== null && viewer.membership.status === "active";
  } else {
    isParticipant =
      viewer.membership !== null && conversation.dmKey !== undefined && conversation.dmKey.split(":").includes(uid);
    const reported = await ctx.db
      .query("messages")
      .withIndex("by_conversation_reported", (q) => q.eq("conversationId", conversationId).eq("reported", true))
      .first();
    adminMayView = reported !== null;
  }

  let allowed = false;
  if (access === "post") allowed = isParticipant;
  else if (access === "read") allowed = isParticipant || (viewer.isTenantAdmin && adminMayView);
  else allowed = viewer.isTenantAdmin && adminMayView;
  if (!allowed) throw notFound("Conversation");
  return conversation;
}
