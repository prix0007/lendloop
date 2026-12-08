/**
 * Owner: chat-backend (task 7.1). Implementation of a FROZEN cross-module helper: the signature and doc
 * comment below must not change (callers in other agents' files depend on them). Import it via
 * convex/lib/helpers.ts. Must run inside a mutation built from convex/lib/functions.ts.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { notImplemented } from "../lib/errors";

/** Creates the loan thread (kind "loan") with owner+borrower participants. Idempotent per loan. */
export async function createLoanThread(_ctx: MutationCtx, _loan: Doc<"loans">): Promise<Id<"conversations">> {
  return notImplemented("createLoanThread");
}

/** Marks the loan's thread readOnly (called on declined/cancelled/returned). No-op if absent. */
export async function closeLoanThread(_ctx: MutationCtx, _loanId: Id<"loans">): Promise<void> {
  return notImplemented("closeLoanThread");
}

/** Returns the tenant's channel conversation, creating it if missing (called by tenants.create). */
export async function ensureChannel(_ctx: MutationCtx, _tenantId: Id<"tenants">): Promise<Id<"conversations">> {
  return notImplemented("ensureChannel");
}
