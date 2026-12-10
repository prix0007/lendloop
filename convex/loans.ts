/** Owner: loans (tasks 5.1–5.4). Spec: tool-lending (+ loan-notifications events, realtime-chat loan threads). */
import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internalQuery, mutation, query } from "./lib/functions";
import { conflict, invalidInput, notFound, rateLimited } from "./lib/errors";
import { requireMember, loadLoanAs, loadTool, type LoanRole } from "./lib/auth";
import { writeAudit } from "./lib/audit";
import { createLoanThread, closeLoanThread, enqueueLoanEvent } from "./lib/helpers";
import { rateLimiter } from "./lib/rateLimits";
import { daysOverdue, isIsoDate, isOverdue, overlaps, todayUtc, validateLoanRange } from "./lib/dates";
import { keys } from "./lib/contracts";
import { LIMITS, type LoanEventType, type LoanStatus } from "./lib/validators";
import { vActivityItem, vIncoming, vLoanView, type LoanView } from "./lib/views";
import { makeLookup, toActivityItem, toLoanView } from "./model/loanViews";

/**
 * The single loan state machine (spec tool-lending "Loan state machine"). Every status change goes
 * through `transition`, which looks the action up here: who may act, the legal source status, the
 * resulting status, the event for the notification pipeline and whether the chat thread closes.
 * Anything not listed is illegal and fails with CONFLICT.
 */
const TRANSITIONS = {
  approve: { as: "owner", from: "pending", to: "approved", event: "loan.approved", closesThread: false },
  decline: { as: "owner", from: "pending", to: "declined", event: "loan.declined", closesThread: true },
  cancel: { as: "borrower", from: "pending", to: "cancelled", event: "loan.cancelled", closesThread: true },
  markReturned: { as: "owner", from: "approved", to: "returned", event: "loan.returned", closesThread: true },
} as const satisfies Record<
  string,
  { as: LoanRole; from: LoanStatus; to: LoanStatus; event: LoanEventType; closesThread: boolean }
>;
type TransitionName = keyof typeof TRANSITIONS;

/** Overlap check against every approved, unreturned loan on the tool (Convex OCC serialises racing approvals). */
async function assertNoOverlap(ctx: MutationCtx, loan: Doc<"loans">): Promise<void> {
  for await (const other of ctx.db
    .query("loans")
    .withIndex("by_tenant_tool_status", (q) =>
      q.eq("tenantId", loan.tenantId).eq("toolId", loan.toolId).eq("status", "approved"),
    )) {
    if (other._id === loan._id || other.returnedAt !== undefined) continue;
    if (overlaps(loan, other)) throw conflict("These dates overlap an existing approved loan");
  }
}

async function transition(
  ctx: MutationCtx,
  args: { tenantId: Id<"tenants">; loanId: Id<"loans"> },
  name: TransitionName,
): Promise<null> {
  const rule = TRANSITIONS[name];
  const viewer = await requireMember(ctx, args.tenantId);
  const loan = await loadLoanAs(ctx, args.tenantId, args.loanId, viewer, rule.as);
  if (loan.status !== rule.from) throw conflict(`This request is ${loan.status} and can't be changed that way`);
  if (name === "approve") await assertNoOverlap(ctx, loan);

  const now = Date.now();
  const patch: Partial<Doc<"loans">> =
    name === "markReturned" ? { status: rule.to, returnedAt: now } : { status: rule.to, decidedAt: now };
  await ctx.db.patch("loans", loan._id, patch);
  const updated: Doc<"loans"> = { ...loan, ...patch };

  await enqueueLoanEvent(ctx, { loan: updated, type: rule.event, actorId: viewer.user._id });
  if (rule.closesThread) await closeLoanThread(ctx, loan._id);
  await writeAudit(ctx, {
    tenantId: loan.tenantId,
    actorId: viewer.user._id,
    action: rule.event,
    targetType: "loan",
    targetId: loan._id,
    metadata: { from: rule.from, to: rule.to, toolId: loan.toolId },
  });
  return null;
}

/** Member who isn't the owner. Validates dates, rate limit, one pending per tool; enqueues loan.requested; creates loan thread. */
export const request = mutation({
  args: { tenantId: v.id("tenants"), toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  returns: v.id("loans"),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    // Borrowing needs real membership; a platform admin in oversight is not a member.
    if (viewer.oversight) throw notFound("Neighbourhood");
    const borrowerId = viewer.user._id;

    const tool = await loadTool(ctx, args.tenantId, args.toolId, viewer);
    if (tool.ownerId === borrowerId) throw invalidInput("toolId", "You can't borrow your own tool");

    if (!isIsoDate(args.startDate) || !isIsoDate(args.endDate)) {
      throw invalidInput(isIsoDate(args.startDate) ? "endDate" : "startDate", "Dates must be YYYY-MM-DD");
    }
    const bad = validateLoanRange(args.startDate, args.endDate, todayUtc());
    if (bad) throw invalidInput(bad.field, bad.message);

    const status = await rateLimiter.limit(ctx, "loanRequest", { key: borrowerId });
    if (!status.ok) throw rateLimited();

    for await (const pending of ctx.db
      .query("loans")
      .withIndex("by_tenant_tool_status", (q) =>
        q.eq("tenantId", args.tenantId).eq("toolId", args.toolId).eq("status", "pending"),
      )) {
      if (pending.borrowerId === borrowerId) throw conflict("You already have a pending request for this tool");
    }

    const loanId = await ctx.db.insert("loans", {
      tenantId: args.tenantId,
      toolId: tool._id,
      ownerId: tool.ownerId,
      borrowerId,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "pending",
      createdAt: Date.now(),
    });
    const loan = await ctx.db.get("loans", loanId);
    if (!loan) throw notFound("Loan");
    await createLoanThread(ctx, loan);
    await enqueueLoanEvent(ctx, { loan, type: "loan.requested", actorId: borrowerId });
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: borrowerId,
      action: "loan.requested",
      targetType: "loan",
      targetId: loanId,
      metadata: { to: "pending", toolId: tool._id, startDate: args.startDate, endDate: args.endDate },
    });
    return loanId;
  },
});

/** Owner. Serializable overlap check vs approved, unreturned loans → CONFLICT. */
export const approve = mutation({
  args: { tenantId: v.id("tenants"), loanId: v.id("loans") },
  returns: v.null(),
  handler: (ctx, args) => transition(ctx, args, "approve"),
});

export const decline = mutation({
  args: { tenantId: v.id("tenants"), loanId: v.id("loans") },
  returns: v.null(),
  handler: (ctx, args) => transition(ctx, args, "decline"),
});

/** Borrower, pending only. */
export const cancel = mutation({
  args: { tenantId: v.id("tenants"), loanId: v.id("loans") },
  returns: v.null(),
  handler: (ctx, args) => transition(ctx, args, "cancel"),
});

/** Owner, approved only. */
export const markReturned = mutation({
  args: { tenantId: v.id("tenants"), loanId: v.id("loans") },
  returns: v.null(),
  handler: (ctx, args) => transition(ctx, args, "markReturned"),
});

const MY_REQUESTS_MAX = 100;
const INCOMING_MAX = 200;

/** Loans where caller is borrower, newest first. */
export const listMyRequests = query({
  args: { tenantId: v.id("tenants") },
  returns: v.array(vLoanView),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_tenant_borrower", (q) => q.eq("tenantId", args.tenantId).eq("borrowerId", viewer.user._id))
      .order("desc")
      .take(MY_REQUESTS_MAX);
    const lookup = makeLookup(ctx);
    const today = todayUtc();
    return await Promise.all(loans.map((l) => toLoanView(ctx, lookup, l, today)));
  },
});

/** Loans on caller's tools, grouped. closed = declined|cancelled|returned. */
export const listIncoming = query({
  args: { tenantId: v.id("tenants") },
  returns: vIncoming,
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_tenant_owner", (q) => q.eq("tenantId", args.tenantId).eq("ownerId", viewer.user._id))
      .order("desc")
      .take(INCOMING_MAX);
    const lookup = makeLookup(ctx);
    const today = todayUtc();
    const views = await Promise.all(loans.map((l) => toLoanView(ctx, lookup, l, today)));
    const out: { pending: LoanView[]; approved: LoanView[]; closed: LoanView[] } = {
      pending: [],
      approved: [],
      closed: [],
    };
    for (const view of views) {
      if (view.status === "pending") out.pending.push(view);
      else if (view.status === "approved") out.approved.push(view);
      else out.closed.push(view);
    }
    return out;
  },
});

/** Cap for the nav cue: anything past 99 renders as "99+", so reading 100 rows is enough. */
const INCOMING_PENDING_COUNT_MAX = 100;

/** Pending requests on the caller's tools (nav cue). Capped at 100; the UI shows "99+" above 99. */
export const incomingPendingCount = query({
  args: { tenantId: v.id("tenants") },
  returns: v.number(),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tenant_owner_status", (q) =>
        q.eq("tenantId", args.tenantId).eq("ownerId", viewer.user._id).eq("status", "pending"),
      )
      .take(INCOMING_PENDING_COUNT_MAX);
    return pending.length;
  },
});

const ACTIVITY_MAX = 20;

/** Owner, borrower or tenant/platform admin; newest first, ≤20. */
export const activity = query({
  args: { tenantId: v.id("tenants"), loanId: v.id("loans") },
  returns: v.array(vActivityItem),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const loan = await loadLoanAs(ctx, args.tenantId, args.loanId, viewer, "participantOrAdmin");
    const events = await ctx.db
      .query("automationEvents")
      .withIndex("by_loan_created", (q) => q.eq("loanId", loan._id))
      .order("desc")
      .take(ACTIVITY_MAX);
    return events.map(toActivityItem);
  },
});

const OVERDUE_SCAN_MAX = LIMITS.overdueBatchMax * 10;

const vOverdueRow = v.object({
  loanId: v.string(),
  toolName: v.string(),
  neighbourhoodName: v.string(),
  endDate: v.string(),
  daysOverdue: v.number(),
  borrower: v.object({ email: v.string(), firstName: v.string() }),
});

/** Cross-tenant. Approved, unreturned, endDate < today, no `sent` reminder for today; ≤ limit (200). */
export const listOverdueInternal = internalQuery({
  args: { today: v.string(), limit: v.number() },
  returns: v.array(vOverdueRow),
  handler: async (ctx, args) => {
    if (!isIsoDate(args.today)) throw invalidInput("today", "today must be YYYY-MM-DD");
    const limit = Number.isFinite(args.limit)
      ? Math.min(LIMITS.overdueBatchMax, Math.max(1, Math.floor(args.limit)))
      : LIMITS.overdueBatchMax;

    const rows: (typeof vOverdueRow.type)[] = [];
    let scanned = 0;
    for await (const loan of ctx.db
      .query("loans")
      .withIndex("by_status_endDate", (q) => q.eq("status", "approved").lt("endDate", args.today))) {
      if (rows.length >= limit || ++scanned > OVERDUE_SCAN_MAX) break;
      if (!isOverdue(loan, args.today)) continue;
      // A `sent` reminder for today excludes the loan; `failed` ones stay eligible (spec).
      const reminder = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("idempotencyKey", keys.reminder(loan._id, args.today)))
        .first();
      if (reminder?.status === "sent") continue;
      const [tool, tenant, borrower] = await Promise.all([
        ctx.db.get("tools", loan.toolId),
        ctx.db.get("tenants", loan.tenantId),
        ctx.db.get("users", loan.borrowerId),
      ]);
      if (!tool || !tenant || !borrower) continue;
      rows.push({
        loanId: loan._id,
        toolName: tool.name,
        neighbourhoodName: tenant.name,
        endDate: loan.endDate,
        daysOverdue: daysOverdue(loan.endDate, args.today),
        borrower: { email: borrower.email, firstName: borrower.firstName },
      });
    }
    return rows;
  },
});
