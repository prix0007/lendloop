/**
 * Owner: auth-roles (task 2.4). Implementation of a FROZEN cross-module helper: the signature and doc
 * comment below must not change (callers in other agents' files depend on them). Import it via
 * convex/lib/helpers.ts. Must run inside a mutation built from convex/lib/functions.ts.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { notImplemented } from "../lib/errors";

/**
 * Removal/leave side effects (spec tenancy): withdraw ALL the member's active listings in the
 * tenant via withdrawTool(..., { force: true }), cancel their pending requests, leave approved
 * loans untouched, set membership.status = "removed". Caller enforces lock-out guards. Audited.
 */
export async function withdrawMember(
  _ctx: MutationCtx,
  _membership: Doc<"memberships">,
  _actorId: Id<"users">,
): Promise<{ toolsWithdrawn: number; requestsCancelled: number }> {
  return notImplemented("withdrawMember");
}
