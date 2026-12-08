/**
 * Owner: auth-roles (task 2.5). Implementation behind the frozen api in convex/admin.ts. Keep the exported
 * signature; authorize first (lib/auth.ts).
 */
import type { PaginationOptions, PaginationResult } from "convex/server";
import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { AuditRow } from "../lib/views";
import { requirePlatformAdmin, requireTenantAdmin } from "../lib/auth";

const MAX_PAGE = 100;

/** tenantId given → that tenant (tenant admin or platform admin). Omitted → platform-wide (platform admin only). */
export async function auditLogImpl(
  ctx: QueryCtx,
  args: { tenantId?: Id<"tenants">; paginationOpts: PaginationOptions },
): Promise<PaginationResult<AuditRow>> {
  const { tenantId } = args;
  const opts: PaginationOptions = {
    ...args.paginationOpts,
    numItems: Math.max(1, Math.min(args.paginationOpts.numItems, MAX_PAGE)),
  };
  let page: PaginationResult<AuditRowDoc>;
  if (tenantId) {
    await requireTenantAdmin(ctx, tenantId);
    page = await ctx.db
      .query("auditLog")
      .withIndex("by_tenant_at", (q) => q.eq("tenantId", tenantId))
      .order("desc")
      .paginate(opts);
  } else {
    await requirePlatformAdmin(ctx);
    page = await ctx.db.query("auditLog").withIndex("by_at").order("desc").paginate(opts);
  }

  const names = new Map<Id<"users">, string | null>();
  const rows: AuditRow[] = [];
  for (const entry of page.page) {
    let actorFirstName: string | null = null;
    if (entry.actorId) {
      if (!names.has(entry.actorId)) {
        const actor = await ctx.db.get(entry.actorId);
        names.set(entry.actorId, actor ? actor.firstName : null);
      }
      actorFirstName = names.get(entry.actorId) ?? null;
    }
    rows.push({
      _id: entry._id,
      tenantId: entry.tenantId ?? null,
      actorFirstName,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      metadata: entry.metadata ?? null,
      at: entry.at,
    });
  }
  return { ...page, page: rows } as PaginationResult<AuditRow>;
}

type AuditRowDoc = Doc<"auditLog">;
