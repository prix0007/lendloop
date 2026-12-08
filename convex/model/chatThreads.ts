/**
 * Owner: chat-backend (task 7.1). Implementation of a FROZEN cross-module helper: the signature and doc
 * comment below must not change (callers in other agents' files depend on them). Import it via
 * convex/lib/helpers.ts. Must run inside a mutation built from convex/lib/functions.ts.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { writeAudit } from "../lib/audit";

/** Creates the loan thread (kind "loan") with owner+borrower participants. Idempotent per loan. */
export async function createLoanThread(ctx: MutationCtx, loan: Doc<"loans">): Promise<Id<"conversations">> {
  const existing = await ctx.db
    .query("conversations")
    .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
    .first();
  if (existing) return existing._id;

  const now = Date.now();
  const conversationId = await ctx.db.insert("conversations", {
    tenantId: loan.tenantId,
    kind: "loan",
    loanId: loan._id,
    lastMessageAt: now,
    readOnly: false,
    createdAt: now,
  });
  // Never insert a duplicate participant if owner and borrower are the same user.
  const userIds = loan.ownerId === loan.borrowerId ? [loan.ownerId] : [loan.ownerId, loan.borrowerId];
  for (const userId of userIds) {
    await ctx.db.insert("conversationParticipants", {
      conversationId,
      tenantId: loan.tenantId,
      userId,
      lastReadAt: now,
      readSeq: 0,
    });
  }
  await writeAudit(ctx, {
    tenantId: loan.tenantId,
    action: "chat.thread_created",
    targetType: "conversation",
    targetId: conversationId,
    metadata: { kind: "loan", loanId: loan._id },
  });
  return conversationId;
}

/** Marks the loan's thread readOnly (called on declined/cancelled/returned). No-op if absent. */
export async function closeLoanThread(ctx: MutationCtx, loanId: Id<"loans">): Promise<void> {
  const thread = await ctx.db
    .query("conversations")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .first();
  if (!thread || thread.readOnly) return;
  await ctx.db.patch(thread._id, { readOnly: true });
  await writeAudit(ctx, {
    tenantId: thread.tenantId,
    action: "chat.thread_closed",
    targetType: "conversation",
    targetId: thread._id,
    metadata: { kind: "loan", loanId },
  });
}

/** Returns the tenant's channel conversation, creating it if missing (called by tenants.create). */
export async function ensureChannel(ctx: MutationCtx, tenantId: Id<"tenants">): Promise<Id<"conversations">> {
  const existing = await ctx.db
    .query("conversations")
    .withIndex("by_tenant_kind", (q) => q.eq("tenantId", tenantId).eq("kind", "channel"))
    .first();
  if (existing) return existing._id;

  const now = Date.now();
  const conversationId = await ctx.db.insert("conversations", {
    tenantId,
    kind: "channel",
    lastMessageAt: now,
    readOnly: false,
    createdAt: now,
  });
  await writeAudit(ctx, {
    tenantId,
    action: "chat.channel_created",
    targetType: "conversation",
    targetId: conversationId,
  });
  return conversationId;
}
