/**
 * Owner: loans (task 5.4). Implementation behind the frozen api in convex/admin.ts. Keep the exported
 * signature; authorize first (lib/auth.ts).
 */
import type { PaginationOptions, PaginationResult } from "convex/server";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import type { LoanStatus } from "../lib/validators";
import type { AdminLoanView } from "../lib/views";
import { requireTenantAdmin } from "../lib/auth";
import { conflict, invalidInput, notFound } from "../lib/errors";
import { writeAudit } from "../lib/audit";
import { closeLoanThread, enqueueLoanEvent } from "../lib/helpers";
import { LIMITS } from "../lib/validators";
import { isOverdue, todayUtc } from "../lib/dates";
import { makeLookup } from "./loanViews";

const MAX_PAGE = 100;

/** Tenant admin / platform admin. Newest first; optional status / overdue-only filters (index-backed). */
export async function listLoansImpl(
  ctx: QueryCtx,
  args: { tenantId: Id<"tenants">; status?: LoanStatus; overdueOnly?: boolean; paginationOpts: PaginationOptions },
): Promise<PaginationResult<AdminLoanView>> {
  await requireTenantAdmin(ctx, args.tenantId);
  const { tenantId } = args;
  const today = todayUtc();
  const opts: PaginationOptions = {
    ...args.paginationOpts,
    numItems: Math.max(1, Math.min(args.paginationOpts.numItems, MAX_PAGE)),
  };

  // Overdue is derived (approved + endDate < today), so only approved loans can match.
  if (args.overdueOnly && args.status && args.status !== "approved") {
    return { page: [], isDone: true, continueCursor: "" };
  }
  const status: LoanStatus | undefined = args.overdueOnly ? "approved" : args.status;

  const result =
    status === undefined
      ? await ctx.db
          .query("loans")
          .withIndex("by_tenant_created", (q) => q.eq("tenantId", tenantId))
          .order("desc")
          .paginate(opts)
      : args.overdueOnly
        ? // Index range (tenant, approved, endDate < today); the returnedAt filter applies to the
          // bounded page only (rows with returnedAt set are skipped, never scanned unboundedly).
          await ctx.db
            .query("loans")
            .withIndex("by_tenant_status_endDate", (q) => q.eq("tenantId", tenantId).eq("status", "approved").lt("endDate", today))
            .order("desc")
            .paginate(opts)
        : await ctx.db
            .query("loans")
            .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", status))
            .order("desc")
            .paginate(opts);

  const lookup = makeLookup(ctx);
  const rows = args.overdueOnly ? result.page.filter((l) => l.returnedAt === undefined) : result.page;
  const page: AdminLoanView[] = await Promise.all(
    rows.map(async (loan) => ({
      _id: loan._id,
      toolName: await lookup.toolName(loan.toolId),
      ownerFirstName: await lookup.firstName(loan.ownerId),
      borrowerFirstName: await lookup.firstName(loan.borrowerId),
      startDate: loan.startDate,
      endDate: loan.endDate,
      status: loan.status,
      overdue: isOverdue(loan, today),
      createdAt: loan.createdAt,
    })),
  );
  return { ...result, page };
}

/**
 * Tenant admin / platform admin. Resolves an approved loan stranded because the owner is no longer an
 * active member (nobody else can mark it returned, and the borrower would be reminded forever):
 * approved → returned, thread closed, loan.returned event to the borrower, audited with byAdmin.
 * Refused (CONFLICT) while the owner is still active, so admins never take over normal owner powers.
 */
export async function resolveOrphanedLoanImpl(
  ctx: MutationCtx,
  args: { tenantId: Id<"tenants">; loanId: Id<"loans">; reason: string },
): Promise<null> {
  const viewer = await requireTenantAdmin(ctx, args.tenantId);
  const reason = args.reason.trim();
  if (reason.length < LIMITS.removalReason.min || reason.length > LIMITS.removalReason.max) {
    throw invalidInput("reason", `Reason must be ${LIMITS.removalReason.min}-${LIMITS.removalReason.max} characters`);
  }
  const loan = await ctx.db.get(args.loanId);
  if (!loan || loan.tenantId !== args.tenantId) throw notFound("Loan");
  if (loan.status !== "approved") throw conflict("Only approved loans can be resolved this way");
  const ownerMembership = await ctx.db
    .query("memberships")
    .withIndex("by_tenant_user", (q) => q.eq("tenantId", args.tenantId).eq("userId", loan.ownerId))
    .unique();
  if (ownerMembership?.status === "active") throw conflict("The owner is still an active member");

  const patch = { status: "returned" as const, returnedAt: Date.now() };
  await ctx.db.patch("loans", loan._id, patch);
  await closeLoanThread(ctx, loan._id);
  await enqueueLoanEvent(ctx, { loan: { ...loan, ...patch }, type: "loan.returned", actorId: viewer.user._id });
  await writeAudit(ctx, {
    tenantId: args.tenantId,
    actorId: viewer.user._id,
    action: "loan.returned",
    targetType: "loan",
    targetId: loan._id,
    metadata: { from: "approved", to: "returned", byAdmin: true, reason, oversight: viewer.oversight, toolId: loan.toolId },
  });
  return null;
}
