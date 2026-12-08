/**
 * Owner: loans (task 5.2). Implementation of a FROZEN cross-module helper: the signature and doc
 * comment below must not change (callers in other agents' files depend on them). Import it via
 * convex/lib/helpers.ts. Must run inside a mutation built from convex/lib/functions.ts.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { notImplemented } from "../lib/errors";

/** Cancels every pending request made by `userId` in `tenantId` (loan.cancelled events, audit). */
export async function cancelPendingRequestsOf(
  _ctx: MutationCtx,
  _tenantId: Id<"tenants">,
  _userId: Id<"users">,
  _actorId: Id<"users">,
): Promise<number> {
  return notImplemented("cancelPendingRequestsOf");
}
