/**
 * Owner: loans (task 5.4). Implementation behind the frozen api in convex/admin.ts. Keep the exported
 * signature; authorize first (lib/auth.ts).
 */
import type { PaginationOptions, PaginationResult } from "convex/server";
import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import type { LoanStatus } from "../lib/validators";
import type { AdminLoanView } from "../lib/views";
import { notImplemented } from "../lib/errors";

/** Tenant admin / platform admin. Newest first; optional status / overdue-only filters (index-backed). */
export async function listLoansImpl(
  _ctx: QueryCtx,
  _args: { tenantId: Id<"tenants">; status?: LoanStatus; overdueOnly?: boolean; paginationOpts: PaginationOptions },
): Promise<PaginationResult<AdminLoanView>> {
  return notImplemented("admin.listLoans");
}
