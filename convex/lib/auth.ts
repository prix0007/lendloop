/**
 * FROZEN CONTRACT (Wave 0) — signatures only. Implemented by agent `auth-roles` (task 2.1).
 * Single authorization choke point — design.md D2. EVERY public query/mutation calls one of
 * these first. Errors: missing/foreign/invisible → NOT_FOUND; insufficient role → FORBIDDEN;
 * no identity → UNAUTHENTICATED.
 *
 * Platform-admin oversight: requireMember/requireTenantAdmin let a platform admin through
 * with `oversight: true` and `membership: null`. Queries cannot write, so the UI calls the
 * mutation `platform.recordOversight({ tenantId })` when a platform admin opens a tenant
 * they are not a member of; mutations performed in oversight are audited by the caller.
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { notImplemented } from "./errors";

export type Ctx = QueryCtx | MutationCtx;

export type TenantViewer = {
  user: Doc<"users">;
  /** null only when `oversight` is true. */
  membership: Doc<"memberships"> | null;
  /** true when access is granted solely because the caller is a platform admin. */
  oversight: boolean;
  isTenantAdmin: boolean;
};

/** Resolves the Clerk identity to the users row. UNAUTHENTICATED if no identity or no row. */
export async function requireUser(_ctx: Ctx): Promise<Doc<"users">> {
  return notImplemented("requireUser");
}

/** FORBIDDEN unless users.platformAdmin. */
export async function requirePlatformAdmin(_ctx: Ctx): Promise<Doc<"users">> {
  return notImplemented("requirePlatformAdmin");
}

/** Active membership required (pending/removed → NOT_FOUND), or platform admin (oversight). */
export async function requireMember(_ctx: Ctx, _tenantId: Id<"tenants">): Promise<TenantViewer> {
  return notImplemented("requireMember");
}

/** As requireMember, then FORBIDDEN unless membership.role === "admin" or platform admin. */
export async function requireTenantAdmin(_ctx: Ctx, _tenantId: Id<"tenants">): Promise<TenantViewer> {
  return notImplemented("requireTenantAdmin");
}

/**
 * Loads a tool in `tenantId`. NOT_FOUND if missing, in another tenant, or (unless
 * opts.includeInactive) inactive. Pass `requireOwner` to also require viewer is the owner.
 */
export async function loadTool(
  _ctx: Ctx,
  _tenantId: Id<"tenants">,
  _toolId: Id<"tools">,
  _viewer: TenantViewer,
  _opts?: { includeInactive?: boolean; requireOwner?: boolean },
): Promise<Doc<"tools">> {
  return notImplemented("loadTool");
}

export type LoanRole = "owner" | "borrower" | "participant" | "participantOrAdmin";

/**
 * Loads a loan in `tenantId` and checks the viewer's relationship:
 * owner | borrower | participant (owner or borrower) | participantOrAdmin (also tenant/platform admin).
 * Any mismatch → NOT_FOUND (admins do NOT get owner/borrower powers).
 */
export async function loadLoanAs(
  _ctx: Ctx,
  _tenantId: Id<"tenants">,
  _loanId: Id<"loans">,
  _viewer: TenantViewer,
  _as: LoanRole,
): Promise<Doc<"loans">> {
  return notImplemented("loadLoanAs");
}

export type ConversationAccess = "read" | "post" | "moderate";

/**
 * Loads a conversation in `tenantId` enforcing spec realtime-chat "Read and post access":
 * - loan: owner/borrower read+post; tenant/platform admin read+moderate
 * - channel: any active member read+post; admin moderate
 * - dm: the two participants read+post; admins read+moderate ONLY if a message in it is reported
 * Anything else → NOT_FOUND. ("post" does not check readOnly/blocks — chat.send does.)
 */
export async function loadConversationAs(
  _ctx: Ctx,
  _tenantId: Id<"tenants">,
  _conversationId: Id<"conversations">,
  _viewer: TenantViewer,
  _access: ConversationAccess,
): Promise<Doc<"conversations">> {
  return notImplemented("loadConversationAs");
}
