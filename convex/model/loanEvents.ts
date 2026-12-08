/**
 * Owner: integration-backend (task 6.2). Implementation of a FROZEN cross-module helper: the signature and doc
 * comment below must not change (callers in other agents' files depend on them). Import it via
 * convex/lib/helpers.ts. Must run inside a mutation built from convex/lib/functions.ts.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { LoanEventType } from "../lib/validators";
import { notImplemented } from "../lib/errors";

/**
 * Inserts an outbox row with the allow-listed LoanEventPayload (lib/contracts.ts) for `loan`,
 * choosing the recipient per spec loan-notifications (requested/cancelled → owner;
 * approved/declined/returned → borrower), mirrors a `delivery` automationEvent (pending), and
 * schedules internal.outbox.deliver immediately. Returns the outbox id.
 */
export async function enqueueLoanEvent(
  _ctx: MutationCtx,
  _args: { loan: Doc<"loans">; type: LoanEventType; actorId: Id<"users"> },
): Promise<Id<"outbox">> {
  return notImplemented("enqueueLoanEvent");
}
