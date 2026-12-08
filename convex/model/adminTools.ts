/**
 * Owner: tools (task 4.2). Implementation behind the frozen api in convex/admin.ts. Keep the exported
 * signature; authorize first (lib/auth.ts).
 */
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { requireTenantAdmin, loadTool } from "../lib/auth";
import { invalidInput } from "../lib/errors";
import { writeAudit } from "../lib/audit";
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
  // The helper's own "tool.removed" row cannot say whether the admin acted in oversight (frozen
  // signature), so a summary row records it (CC7.2). No duplicate action name.
  await writeAudit(ctx, {
    tenantId: args.tenantId,
    actorId: viewer.user._id,
    action: "tool.removed.admin",
    targetType: "tool",
    targetId: tool._id,
    metadata: { removalReason: reason, oversight: viewer.oversight },
  });
  return null;
}
