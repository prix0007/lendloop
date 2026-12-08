/**
 * FROZEN (Wave 0). Admin API surface. Do not edit: each handler delegates to an implementation
 * owned by one agent —
 *   listLoans ............................ model/adminLoans.ts      (loans, 5.4)
 *   auditLog ............................. model/adminAudit.ts      (auth-roles, 2.5)
 *   removeListing ........................ model/adminTools.ts      (tools, 4.2)
 *   listFailedAutomation, requeueOutbox .. model/adminAutomation.ts (integration-backend, 6.5)
 * Implementations perform their own authorization (lib/auth.ts) as their first statement.
 */
import { v } from "convex/values";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { mutation, query } from "./lib/functions";
import { listLoansImpl, resolveOrphanedLoanImpl } from "./model/adminLoans";
import { auditLogImpl } from "./model/adminAudit";
import { removeListingImpl } from "./model/adminTools";
import { listFailedAutomationImpl, requeueOutboxImpl } from "./model/adminAutomation";
import { vLoanStatus } from "./lib/validators";
import { vAdminLoanView, vAuditRow, vFailedAutomation } from "./lib/views";

/** Tenant admin / platform admin. Returns PaginationResult<AdminLoanView>, newest first. */
export const listLoans = query({
  args: {
    tenantId: v.id("tenants"),
    status: v.optional(vLoanStatus),
    overdueOnly: v.optional(v.boolean()),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(vAdminLoanView),
  handler: (ctx, args) => listLoansImpl(ctx, args),
});

/** tenantId given → that tenant (tenant admin or platform admin). Omitted → all (platform admin only). */
export const listFailedAutomation = query({
  args: { tenantId: v.optional(v.id("tenants")) },
  returns: vFailedAutomation,
  handler: (ctx, args) => listFailedAutomationImpl(ctx, args),
});

/** Returns PaginationResult<AuditRow>. tenantId omitted → platform-wide (platform admin only). */
export const auditLog = query({
  args: { tenantId: v.optional(v.id("tenants")), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(vAuditRow),
  handler: (ctx, args) => auditLogImpl(ctx, args),
});

/** Reason 1–200 chars. withdrawTool(..., { removalReason }). */
export const removeListing = mutation({
  args: { tenantId: v.id("tenants"), toolId: v.id("tools"), reason: v.string() },
  returns: v.null(),
  handler: (ctx, args) => removeListingImpl(ctx, args),
});

/** Failed → pending, attempts reset, deliver scheduled now. Audited. */
export const requeueOutbox = mutation({
  args: { tenantId: v.id("tenants"), outboxId: v.id("outbox") },
  returns: v.null(),
  handler: (ctx, args) => requeueOutboxImpl(ctx, args),
});

/** Reason 1-200 chars. Approved loan whose owner left: admin marks it returned (audited, byAdmin). CONFLICT if the owner is still active. */
export const resolveOrphanedLoan = mutation({
  args: { tenantId: v.id("tenants"), loanId: v.id("loans"), reason: v.string() },
  returns: v.null(),
  handler: (ctx, args) => resolveOrphanedLoanImpl(ctx, args),
});
