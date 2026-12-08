/** Owner: integration-backend (task 6.3). Design D8 idempotency; spec overdue-reminders, automation-observability. */
import { internalMutation, internalQuery } from "./lib/functions";
import { keys, vAutomationEventBody, vWorkflowErrorBody, type OverdueLoansResponse } from "./lib/contracts";
import { writeAudit } from "./lib/audit";
import { invalidInput, notFound } from "./lib/errors";
import { daysOverdue, isIsoDate, isOverdue } from "./lib/dates";
import { LIMITS } from "./lib/validators";
import { redactText } from "./model/automationText";
import { v } from "convex/values";

const vWriteBackResult = v.object({ result: v.union(v.literal("created"), v.literal("duplicate")) });

/** Pending-reminder rows skipped (already reminded today) count against this scan budget. */
const OVERDUE_SCAN_MAX = 1000;

/** Upsert by idempotencyKey; only failed→sent upgrade allowed. Unknown loanId → throws (http returns 404). */
export const recordEvent = internalMutation({
  args: { body: vAutomationEventBody },
  returns: vWriteBackResult,
  handler: async (ctx, { body }) => {
    const loanId = ctx.db.normalizeId("loans", body.loanId);
    const loan = loanId ? await ctx.db.get(loanId) : null;
    if (!loan) throw notFound("Loan");

    // The key must be one of the sanctioned formats for this kind and loan (design D8).
    if (body.kind === "reminder") {
      const prefix = `reminder:${loan._id}:`;
      if (!body.idempotencyKey.startsWith(prefix) || !isIsoDate(body.idempotencyKey.slice(prefix.length))) {
        throw invalidInput("idempotencyKey", "Invalid idempotency key");
      }
    } else {
      const eventId = body.idempotencyKey.startsWith("notify:") ? body.idempotencyKey.slice("notify:".length) : "";
      if (!eventId || body.idempotencyKey !== keys.notify(eventId)) throw invalidInput("idempotencyKey", "Invalid idempotency key");
      const outboxRow = await ctx.db
        .query("outbox")
        .withIndex("by_eventId", (q) => q.eq("eventId", eventId))
        .first();
      if (outboxRow && outboxRow.loanId !== loan._id) throw invalidInput("idempotencyKey", "Invalid idempotency key");
    }

    const detail = body.detail === undefined ? undefined : redactText(body.detail);
    const now = Date.now();
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", body.idempotencyKey))
      .unique();

    if (existing) {
      if (existing.status === "failed" && body.status === "sent") {
        await ctx.db.patch(existing._id, { status: "sent", channel: body.channel, detail, updatedAt: now });
        await writeAudit(ctx, {
          tenantId: loan.tenantId,
          action: `automation.${body.kind}_upgraded`,
          targetType: "loan",
          targetId: loan._id,
          metadata: { kind: body.kind, status: "sent" },
        });
      }
      return { result: "duplicate" as const };
    }

    await ctx.db.insert("automationEvents", {
      tenantId: loan.tenantId,
      idempotencyKey: body.idempotencyKey,
      loanId: loan._id,
      kind: body.kind,
      status: body.status,
      channel: body.channel,
      detail,
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      tenantId: loan.tenantId,
      action: `automation.${body.kind}_recorded`,
      targetType: "loan",
      targetId: loan._id,
      metadata: { kind: body.kind, status: body.status, channel: body.channel },
    });
    return { result: "created" as const };
  },
});

/** Redacts emails, truncates to 500; tenant resolved from loanId when present. */
export const recordWorkflowError = internalMutation({
  args: { body: vWorkflowErrorBody },
  returns: vWriteBackResult,
  handler: async (ctx, { body }) => {
    if (body.idempotencyKey !== keys.workflowError(body.executionId) || !body.executionId) {
      throw invalidInput("idempotencyKey", "Invalid idempotency key");
    }
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", body.idempotencyKey))
      .unique();
    if (existing) return { result: "duplicate" as const };

    // An unknown or foreign-looking loanId must not make an error report fail; it just stays tenant-less.
    const loanId = body.loanId ? ctx.db.normalizeId("loans", body.loanId) : null;
    const loan = loanId ? await ctx.db.get(loanId) : null;
    const now = Date.now();
    const detail = redactText(`${body.workflowName} / ${body.lastNodeExecuted}: ${body.message}`);
    await ctx.db.insert("automationEvents", {
      tenantId: loan?.tenantId,
      idempotencyKey: body.idempotencyKey,
      loanId: loan?._id,
      kind: "workflow_error",
      status: "failed",
      detail,
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      tenantId: loan?.tenantId,
      action: "automation.workflow_error_recorded",
      targetType: "loan",
      targetId: loan?._id ?? "none",
      metadata: { kind: "workflow_error" },
    });
    return { result: "created" as const };
  },
});

type OverdueCursor = { endDate: string; loanId: string };

/**
 * Overdue approved loans across all tenants (design D8), oldest first, at most
 * LIMITS.overdueBatchMax per page, leaving out loans with a `sent` reminder for `today`.
 * When a page stops early (batch or scan budget) `nextCursor` names the last loan examined; pass it back
 * as `after` to continue, so no overdue loan is silently dropped.
 */
export const listOverdue = internalQuery({
  args: {
    today: v.string(),
    after: v.optional(v.object({ endDate: v.string(), loanId: v.string() })),
  },
  returns: v.object({
    loans: v.array(
      v.object({
        loanId: v.string(),
        toolName: v.string(),
        neighbourhoodName: v.string(),
        endDate: v.string(),
        daysOverdue: v.number(),
        borrower: v.object({ email: v.string(), firstName: v.string() }),
      }),
    ),
    nextCursor: v.union(v.null(), v.object({ endDate: v.string(), loanId: v.string() })),
  }),
  handler: async (ctx, { today, after }): Promise<{ loans: OverdueLoansResponse["loans"]; nextCursor: OverdueCursor | null }> => {
    if (!isIsoDate(today)) throw invalidInput("today", "Invalid date");
    if (after && !isIsoDate(after.endDate)) throw invalidInput("after", "Invalid cursor");
    const loans: OverdueLoansResponse["loans"] = [];
    let scanned = 0;
    let last: OverdueCursor | null = null;
    let truncated = false;

    // Rows are ordered (endDate, _creationTime). Resume after the cursor loan within its own endDate, then
    // continue with later dates. The cursor loan is looked up for its creation time, so it may have changed
    // status since the previous page.
    const ranges: Array<(q: any) => any> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (after) {
      const cursorId = ctx.db.normalizeId("loans", after.loanId);
      const cursorLoan = cursorId ? await ctx.db.get(cursorId) : null;
      if (cursorLoan && cursorLoan.endDate === after.endDate) {
        const created = cursorLoan._creationTime;
        ranges.push((q) => q.eq("status", "approved").eq("endDate", after.endDate).gt("_creationTime", created));
      } else if (after.endDate < today) {
        ranges.push((q) => q.eq("status", "approved").eq("endDate", after.endDate));
      }
      ranges.push((q) => q.eq("status", "approved").gt("endDate", after.endDate).lt("endDate", today));
    } else {
      ranges.push((q) => q.eq("status", "approved").lt("endDate", today));
    }

    scan: for (const range of ranges) {
      const candidates = ctx.db.query("loans").withIndex("by_status_endDate", range);
      for await (const loan of candidates) {
        if (loans.length >= LIMITS.overdueBatchMax || ++scanned > OVERDUE_SCAN_MAX) {
          truncated = true;
          break scan;
        }
        last = { endDate: loan.endDate, loanId: loan._id };
        if (!isOverdue(loan, today)) continue;
        const reminded = await ctx.db
          .query("automationEvents")
          .withIndex("by_key", (q) => q.eq("idempotencyKey", keys.reminder(loan._id, today)))
          .unique();
        if (reminded && reminded.status === "sent") continue;
        const [tool, tenant, borrower] = await Promise.all([
          ctx.db.get(loan.toolId),
          ctx.db.get(loan.tenantId),
          ctx.db.get(loan.borrowerId),
        ]);
        if (!tool || !tenant || !borrower) continue;
        // No reminders for loans nobody can resolve: borrower or owner is no longer an active member.
        const [borrowerM, ownerM] = await Promise.all([
          ctx.db
            .query("memberships")
            .withIndex("by_tenant_user", (q) => q.eq("tenantId", loan.tenantId).eq("userId", loan.borrowerId))
            .unique(),
          ctx.db
            .query("memberships")
            .withIndex("by_tenant_user", (q) => q.eq("tenantId", loan.tenantId).eq("userId", loan.ownerId))
            .unique(),
        ]);
        if (borrowerM?.status !== "active" || ownerM?.status !== "active") continue;
        loans.push({
          loanId: loan._id,
          toolName: tool.name,
          neighbourhoodName: tenant.name,
          endDate: loan.endDate,
          daysOverdue: daysOverdue(loan.endDate, today),
          borrower: { email: borrower.email, firstName: borrower.firstName },
        });
      }
    }
    return { loans, nextCursor: truncated ? last : null };
  },
});
