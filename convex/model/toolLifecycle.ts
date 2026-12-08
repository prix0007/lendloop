/**
 * Owner: tools (task 4.2). Implementation of a FROZEN cross-module helper: the signature and doc
 * comment below must not change (callers in other agents' files depend on them). Import it via
 * convex/lib/helpers.ts. Must run inside a mutation built from convex/lib/functions.ts.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { notImplemented } from "../lib/errors";

/**
 * Deactivates a listing (soft delete) and declines its pending requests (each → loan.declined
 * event + closeLoanThread). Throws CONFLICT if an approved, unreturned loan exists — unless
 * `opts.force` (member removal/leave: spec tenancy), in which case the listing is deactivated
 * anyway and the approved loan is left to be resolved normally.
 * `opts.removalReason` is set for admin removals (sets removedBy/removalReason). Audits each change.
 */
export async function withdrawTool(
  _ctx: MutationCtx,
  _tool: Doc<"tools">,
  _actorId: Id<"users">,
  _opts?: { removalReason?: string; force?: boolean },
): Promise<void> {
  return notImplemented("withdrawTool");
}
