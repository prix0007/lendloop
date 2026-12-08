/**
 * Owner: integration-backend (task 6.2). Implementation of a FROZEN cross-module helper: the signature and doc
 * comment below must not change (callers in other agents' files depend on them). Import it via
 * convex/lib/helpers.ts. Must run inside a mutation built from convex/lib/functions.ts.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { LoanEventType } from "../lib/validators";
import { keys, type LoanEventPayload } from "../lib/contracts";
import { notFound } from "../lib/errors";
import { writeAudit } from "../lib/audit";

/** Event types whose recipient is the tool owner; every other type notifies the borrower. */
const OWNER_RECIPIENT: ReadonlySet<LoanEventType> = new Set<LoanEventType>(["loan.requested", "loan.cancelled"]);

/**
 * Inserts an outbox row with the allow-listed LoanEventPayload (lib/contracts.ts) for `loan`,
 * choosing the recipient per spec loan-notifications (requested/cancelled → owner;
 * approved/declined/returned → borrower), mirrors a `delivery` automationEvent (pending), and
 * schedules internal.outbox.deliver immediately. Returns the outbox id.
 */
export async function enqueueLoanEvent(
  ctx: MutationCtx,
  args: { loan: Doc<"loans">; type: LoanEventType; actorId: Id<"users"> },
): Promise<Id<"outbox">> {
  const { loan, type, actorId } = args;
  const recipientId = OWNER_RECIPIENT.has(type) ? loan.ownerId : loan.borrowerId;
  const [tool, tenant, recipient, actor] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.tenantId),
    ctx.db.get(recipientId),
    ctx.db.get(actorId),
  ]);
  if (!tool || !tenant || !recipient || !actor) throw notFound("Loan context");

  const now = Date.now();
  const eventId = crypto.randomUUID();
  // Built field by field: this is the exact allow-list (spec loan-notifications "Minimal event payload").
  const payload: LoanEventPayload = {
    eventId,
    type,
    occurredAt: new Date(now).toISOString(),
    loan: { id: loan._id, startDate: loan.startDate, endDate: loan.endDate },
    tool: { name: tool.name },
    neighbourhood: { name: tenant.name },
    recipient: { email: recipient.email, firstName: recipient.firstName },
    actor: { firstName: actor.firstName },
  };

  const outboxId = await ctx.db.insert("outbox", {
    tenantId: loan.tenantId,
    eventId,
    type,
    loanId: loan._id,
    // Lets account deletion find and scrub this row (users.removeFromClerk).
    recipientId,
    actorId,
    payload,
    status: "pending",
    attempts: 0,
    nextAttemptAt: now,
    createdAt: now,
  });
  await ctx.db.insert("automationEvents", {
    tenantId: loan.tenantId,
    idempotencyKey: keys.delivery(eventId),
    loanId: loan._id,
    kind: "delivery",
    status: "pending",
    createdAt: now,
    updatedAt: now,
  });
  await writeAudit(ctx, {
    tenantId: loan.tenantId,
    actorId,
    action: "outbox.enqueued",
    targetType: "outbox",
    targetId: outboxId,
    metadata: { type, loanId: loan._id },
  });
  await ctx.scheduler.runAfter(0, internal.outbox.deliver, { outboxId });
  return outboxId;
}
