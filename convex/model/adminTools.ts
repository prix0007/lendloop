/**
 * Owner: tools (task 4.2). Implementation behind the frozen api in convex/admin.ts. Keep the exported
 * signature; authorize first (lib/auth.ts).
 */
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { requireTenantAdmin, loadTool } from "../lib/auth";
import { invalidInput } from "../lib/errors";
import { LIMITS } from "../lib/validators";
import { withdrawTool } from "./toolLifecycle";

/** Tenant admin / platform admin. Reason 1–200 chars → withdrawTool(..., { removalReason }). */
export async function removeListingImpl(
  ctx: MutationCtx,
  args: { tenantId: Id<"tenants">; toolId: Id<"tools">; reason: string },
): Promise<null> {
  const viewer = await requireTenantAdmin(ctx, args.tenantId);
  const reason = args.reason.trim();
  if (reason.length < LIMITS.removalReason.min || reason.length > LIMITS.removalReason.max) {
    throw invalidInput(
      "reason",
      `Reason must be ${LIMITS.removalReason.min}-${LIMITS.removalReason.max} characters`,
    );
  }
  // Already-removed or foreign tools are NOT_FOUND (nothing to moderate, no existence leak).
  const tool = await loadTool(ctx, args.tenantId, args.toolId, viewer);
  await withdrawTool(ctx, tool, viewer.user._id, { removalReason: reason });
  return null;
}
