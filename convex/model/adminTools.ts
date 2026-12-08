/**
 * Owner: tools (task 4.2). Implementation behind the frozen api in convex/admin.ts. Keep the exported
 * signature; authorize first (lib/auth.ts).
 */
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { notImplemented } from "../lib/errors";

/** Tenant admin / platform admin. Reason 1–200 chars → withdrawTool(..., { removalReason }). */
export async function removeListingImpl(
  _ctx: MutationCtx,
  _args: { tenantId: Id<"tenants">; toolId: Id<"tools">; reason: string },
): Promise<null> {
  return notImplemented("admin.removeListing");
}
