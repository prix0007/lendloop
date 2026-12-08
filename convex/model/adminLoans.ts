/**
 * Owner: loans (task 5.4). Implementation behind the frozen api in convex/admin.ts. Keep the exported
 * signature; authorize first (lib/auth.ts).
 */
import type { PaginationOptions, PaginationResult } from "convex/server";
import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import type { LoanStatus } from "../lib/validators";
import type { AdminLoanView } from "../lib/views";
import { requireTenantAdmin } from "../lib/auth";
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
        ? // Approved-and-unreturned loans of one tenant stay few (returned loans leave the set), so a
          // date predicate on top of the tenant-prefixed (tenantId, status) index range is bounded.
          await ctx.db
            .query("loans")
            .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", "approved"))
            .order("desc")
            .filter((q) => q.lt(q.field("endDate"), today))
            .paginate(opts)
        : await ctx.db
            .query("loans")
            .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", status))
            .order("desc")
            .paginate(opts);

  const lookup = makeLookup(ctx);
  const page: AdminLoanView[] = await Promise.all(
    result.page.map(async (loan) => ({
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
