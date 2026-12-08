/**
 * Owner: integration-backend (task 6.5). Implementation behind the frozen api in convex/admin.ts. Keep the exported
 * signature; authorize first (lib/auth.ts).
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { FailedAutomation } from "../lib/views";
import { requirePlatformAdmin, requireTenantAdmin } from "../lib/auth";
import { conflict, notFound } from "../lib/errors";
import { keys } from "../lib/contracts";
import { writeAudit } from "../lib/audit";

/** Rows per list (bounded read). */
const LIST_MAX = 50;

/** tenantId given → that tenant (tenant admin or platform admin). Omitted → all (platform admin only). */
export async function listFailedAutomationImpl(
  ctx: QueryCtx,
  args: { tenantId?: Id<"tenants"> },
): Promise<FailedAutomation> {
  const { tenantId } = args;
  if (tenantId) await requireTenantAdmin(ctx, tenantId);
  else await requirePlatformAdmin(ctx);

  const failedRows = tenantId
    ? await ctx.db
        .query("outbox")
        .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", "failed"))
        .order("desc")
        .take(LIST_MAX)
    : await ctx.db
        .query("outbox")
        .withIndex("by_status_next", (q) => q.eq("status", "failed"))
        .order("desc")
        .take(LIST_MAX);
  const errorRows = tenantId
    ? await ctx.db
        .query("automationEvents")
        .withIndex("by_tenant_kind_created", (q) => q.eq("tenantId", tenantId).eq("kind", "workflow_error"))
        .order("desc")
        .take(LIST_MAX)
    : await ctx.db
        .query("automationEvents")
        .withIndex("by_kind_created", (q) => q.eq("kind", "workflow_error"))
        .order("desc")
        .take(LIST_MAX);

  return {
    failedDeliveries: failedRows
      .map((r) => ({
        outboxId: r._id,
        tenantId: r.tenantId,
        loanId: r.loanId,
        type: r.type,
        attempts: r.attempts,
        lastError: r.lastError ?? null,
        createdAt: r.createdAt,
      }))
      .sort((a, b) => b.createdAt - a.createdAt),
    workflowErrors: errorRows.map((r) => ({
      _id: r._id,
      tenantId: r.tenantId ?? null,
      detail: r.detail ?? null,
      createdAt: r.createdAt,
    })),
  };
}

/** Tenant admin / platform admin. failed → pending, attempts reset, deliver scheduled now. Audited. */
export async function requeueOutboxImpl(
  ctx: MutationCtx,
  args: { tenantId: Id<"tenants">; outboxId: Id<"outbox"> },
): Promise<null> {
  const viewer = await requireTenantAdmin(ctx, args.tenantId);
  const row = await ctx.db.get(args.outboxId);
  // A row from another tenant is indistinguishable from a missing one.
  if (!row || row.tenantId !== args.tenantId) throw notFound("Delivery");
  if (row.status !== "failed") throw conflict("Only failed deliveries can be re-queued");
  // A scrubbed row (recipient deleted / personal data erased) can no longer be delivered.
  const recipientEmail = (row.payload as { recipient?: { email?: unknown } } | null)?.recipient?.email;
  if (typeof recipientEmail !== "string" || recipientEmail === "" || recipientEmail.endsWith("@deleted.invalid")) {
    throw conflict("The recipient is no longer available");
  }

  const now = Date.now();
  await ctx.db.patch(row._id, { status: "pending", attempts: 0, nextAttemptAt: now, lastError: undefined });
  const mirror = await ctx.db
    .query("automationEvents")
    .withIndex("by_key", (q) => q.eq("idempotencyKey", keys.delivery(row.eventId)))
    .unique();
  if (mirror) await ctx.db.patch(mirror._id, { status: "pending", detail: undefined, updatedAt: now });
  await writeAudit(ctx, {
    tenantId: row.tenantId,
    actorId: viewer.user._id,
    action: "outbox.requeued",
    targetType: "outbox",
    targetId: row._id,
    metadata: { type: row.type, oversight: viewer.oversight },
  });
  await ctx.scheduler.runAfter(0, internal.outbox.deliver, { outboxId: row._id });
  return null;
}
