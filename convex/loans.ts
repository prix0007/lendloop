/** Owner: loans (tasks 5.1–5.4). Spec: tool-lending (+ loan-notifications events, realtime-chat loan threads). */
import { v } from "convex/values";
import { internalQuery, mutation, query } from "./lib/functions";
import { notImplementedAs } from "./lib/errors";
import { vActivityItem, vIncoming, vLoanView } from "./lib/views";

/** Member who isn't the owner. Validates dates, rate limit, one pending per tool; enqueues loan.requested; creates loan thread. */
export const request = mutation({
  args: { tenantId: v.id("tenants"), toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  returns: v.id("loans"),
  handler: async () => notImplementedAs(v.id("loans"), "loans.request"),
});

/** Owner. Serializable overlap check vs approved, unreturned loans → CONFLICT. */
export const approve = mutation({
  args: { tenantId: v.id("tenants"), loanId: v.id("loans") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "loans.approve"),
});

export const decline = mutation({
  args: { tenantId: v.id("tenants"), loanId: v.id("loans") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "loans.decline"),
});

/** Borrower, pending only. */
export const cancel = mutation({
  args: { tenantId: v.id("tenants"), loanId: v.id("loans") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "loans.cancel"),
});

/** Owner, approved only. */
export const markReturned = mutation({
  args: { tenantId: v.id("tenants"), loanId: v.id("loans") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "loans.markReturned"),
});

/** Loans where caller is borrower, newest first. */
export const listMyRequests = query({
  args: { tenantId: v.id("tenants") },
  returns: v.array(vLoanView),
  handler: async () => notImplementedAs(v.array(vLoanView), "loans.listMyRequests"),
});

/** Loans on caller's tools, grouped. closed = declined|cancelled|returned. */
export const listIncoming = query({
  args: { tenantId: v.id("tenants") },
  returns: vIncoming,
  handler: async () => notImplementedAs(vIncoming, "loans.listIncoming"),
});

/** Owner, borrower or tenant/platform admin; newest first, ≤20. */
export const activity = query({
  args: { tenantId: v.id("tenants"), loanId: v.id("loans") },
  returns: v.array(vActivityItem),
  handler: async () => notImplementedAs(v.array(vActivityItem), "loans.activity"),
});

/** Cross-tenant. Approved, unreturned, endDate < today, no `sent` reminder for today; ≤ limit (200). */
export const listOverdueInternal = internalQuery({
  args: { today: v.string(), limit: v.number() },
  returns: v.array(
    v.object({
      loanId: v.string(),
      toolName: v.string(),
      neighbourhoodName: v.string(),
      endDate: v.string(),
      daysOverdue: v.number(),
      borrower: v.object({ email: v.string(), firstName: v.string() }),
    }),
  ),
  handler: async () => notImplementedAs(v.array(
    v.object({
      loanId: v.string(),
      toolName: v.string(),
      neighbourhoodName: v.string(),
      endDate: v.string(),
      daysOverdue: v.number(),
      borrower: v.object({ email: v.string(), firstName: v.string() }),
    }),
  ), "loans.listOverdueInternal"),
});
