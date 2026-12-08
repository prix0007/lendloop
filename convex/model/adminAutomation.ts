/**
 * Owner: integration-backend (task 6.5). Implementation behind the frozen api in convex/admin.ts. Keep the exported
 * signature; authorize first (lib/auth.ts).
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import type { FailedAutomation } from "../lib/views";
import { notImplemented } from "../lib/errors";

/** tenantId given → that tenant (tenant admin or platform admin). Omitted → all (platform admin only). */
export async function listFailedAutomationImpl(
  _ctx: QueryCtx,
  _args: { tenantId?: Id<"tenants"> },
): Promise<FailedAutomation> {
  return notImplemented("admin.listFailedAutomation");
}

/** Tenant admin / platform admin. failed → pending, attempts reset, deliver scheduled now. Audited. */
export async function requeueOutboxImpl(
  _ctx: MutationCtx,
  _args: { tenantId: Id<"tenants">; outboxId: Id<"outbox"> },
): Promise<null> {
  return notImplemented("admin.requeueOutbox");
}
