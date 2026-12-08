/**
 * Owner: auth-roles (task 2.5). Implementation behind the frozen api in convex/admin.ts. Keep the exported
 * signature; authorize first (lib/auth.ts).
 */
import type { PaginationOptions, PaginationResult } from "convex/server";
import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import type { AuditRow } from "../lib/views";
import { notImplemented } from "../lib/errors";

/** tenantId given → that tenant (tenant admin or platform admin). Omitted → platform-wide (platform admin only). */
export async function auditLogImpl(
  _ctx: QueryCtx,
  _args: { tenantId?: Id<"tenants">; paginationOpts: PaginationOptions },
): Promise<PaginationResult<AuditRow>> {
  return notImplemented("admin.auditLog");
}
