/** Owner: dashboard-backend (tasks 8.1–8.2). Spec: admin-dashboard; design D18. Counts only. */
import { v } from "convex/values";
import { internalMutation, query } from "./lib/functions";
import { requirePlatformAdmin, requireTenantAdmin } from "./lib/auth";
import { appError } from "./lib/errors";
import { todayUtc } from "./lib/dates";
import { activeTools, loansByStatus, membershipsByStatus, outboxByStatus } from "./lib/counters";
import { vPlatformDashboard, vTenantDashboard } from "./lib/views";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Read bounds. When a bound is hit the figure saturates at the bound (never an unbounded scan). */
const MAX_APPROVED_SCAN = 8000;
const MAX_RECENT = 5000;
/**
 * Platform view read budget (documents, excluding aggregate-component reads):
 *   users + tenants + tenants * (overdue + upcoming + recent + errors) + 2 * global events + 1
 * = 5000 + 101 + 100 * 100 + 2 * 1500 + 1 = 18,102, kept under 20k (Convex limit is 32k).
 */
export const PLATFORM_MAX_TENANTS = 100;
export const PLATFORM_MAX_USERS = 5000;
export const PLATFORM_MAX_PER_TENANT_READS = 25; // each of: overdue, upcoming, recent, errors
export const PLATFORM_MAX_GLOBAL_EVENTS = 1500;
export const PLATFORM_READ_BUDGET =
  PLATFORM_MAX_USERS +
  (PLATFORM_MAX_TENANTS + 1) +
  PLATFORM_MAX_TENANTS * 4 * PLATFORM_MAX_PER_TENANT_READS +
  2 * PLATFORM_MAX_GLOBAL_EVENTS +
  1;
const REBUILD_MAX_DOCS = 2000;

const LOAN_STATUSES = ["pending", "approved", "returned", "declined", "cancelled"] as const;
type LoanCounts = Record<(typeof LOAN_STATUSES)[number], number>;

/**
 * Approved loans of a tenant via by_tenant_status_endDate: overdue (endDate < today) and still
 * running or upcoming (endDate >= today), each bounded. Returned loans are filtered afterwards.
 */
async function approvedByEnd(ctx: QueryCtx, tenantId: Id<"tenants">, today: string, perSide: number) {
  const [late, current] = await Promise.all([
    ctx.db
      .query("loans")
      .withIndex("by_tenant_status_endDate", (q) => q.eq("tenantId", tenantId).eq("status", "approved").lt("endDate", today))
      .take(perSide),
    ctx.db
      .query("loans")
      .withIndex("by_tenant_status_endDate", (q) => q.eq("tenantId", tenantId).eq("status", "approved").gte("endDate", today))
      .take(perSide),
  ]);
  return [...late, ...current];
}

/** Counts started (onLoan) and overdue loans among a tenant's approved loans. */
function classifyApproved(loans: Pick<Doc<"loans">, "startDate" | "endDate" | "returnedAt">[], today: string) {
  let onLoan = 0;
  let overdue = 0;
  for (const l of loans) {
    if (l.returnedAt !== undefined) continue;
    if (l.startDate <= today) onLoan++;
    if (l.endDate < today) overdue++;
  }
  return { onLoan, overdue };
}

function exact<K extends string | boolean>(key: K) {
  return { lower: { key, inclusive: true }, upper: { key, inclusive: true } };
}

async function loanCounts(ctx: QueryCtx, tenantId: Id<"tenants">): Promise<LoanCounts> {
  const counts = await Promise.all(LOAN_STATUSES.map((s) => loansByStatus.count(ctx, { namespace: tenantId, bounds: exact(s) })));
  return Object.fromEntries(LOAN_STATUSES.map((s, i) => [s, counts[i]])) as LoanCounts;
}

/** Aggregate-backed counts shared by both dashboards. */
async function aggregateFigures(ctx: QueryCtx, tenantId: Id<"tenants">) {
  const [loans, activeMembers, pendingMembers, activeListings, failedDeliveries] = await Promise.all([
    loanCounts(ctx, tenantId),
    membershipsByStatus.count(ctx, { namespace: tenantId, bounds: exact("active") }),
    membershipsByStatus.count(ctx, { namespace: tenantId, bounds: exact("pending") }),
    activeTools.count(ctx, { namespace: tenantId, bounds: exact(true) }),
    outboxByStatus.count(ctx, { namespace: tenantId, bounds: exact("failed") }),
  ]);
  return { loans, activeMembers, pendingMembers, activeListings, failedDeliveries };
}

export const tenant = query({
  args: { tenantId: v.id("tenants") },
  returns: vTenantDashboard,
  handler: async (ctx, { tenantId }) => {
    await requireTenantAdmin(ctx, tenantId);
    const now = Date.now();
    const since = now - 7 * DAY_MS;
    const [agg, approved, recentLoans, reminders, errors, lastReminder] = await Promise.all([
      aggregateFigures(ctx, tenantId),
      approvedByEnd(ctx, tenantId, todayUtc(now), MAX_APPROVED_SCAN / 2),
      ctx.db
        .query("loans")
        .withIndex("by_tenant_created", (q) => q.eq("tenantId", tenantId).gte("createdAt", since))
        .take(MAX_RECENT),
      ctx.db
        .query("automationEvents")
        .withIndex("by_tenant_kind_created", (q) => q.eq("tenantId", tenantId).eq("kind", "reminder").gte("createdAt", since))
        .take(MAX_RECENT),
      ctx.db
        .query("automationEvents")
        .withIndex("by_tenant_kind_created", (q) => q.eq("tenantId", tenantId).eq("kind", "workflow_error").gte("createdAt", since))
        .take(MAX_RECENT),
      ctx.db
        .query("automationEvents")
        .withIndex("by_tenant_kind_created", (q) => q.eq("tenantId", tenantId).eq("kind", "reminder"))
        .order("desc")
        .first(),
    ]);
    const { onLoan, overdue } = classifyApproved(approved, todayUtc(now));
    return {
      ...agg,
      onLoan,
      overdue,
      requestsLast7d: recentLoans.length,
      remindersLast7d: reminders.filter((e) => e.status === "sent").length,
      workflowErrorsLast7d: errors.length,
      lastReminderRunAt: lastReminder ? lastReminder.createdAt : null,
    };
  },
});

export const platform = query({
  args: {},
  returns: vPlatformDashboard,
  handler: async (ctx) => {
    await requirePlatformAdmin(ctx);
    const now = Date.now();
    const today = todayUtc(now);
    const since = now - 7 * DAY_MS;
    const tenantDocs = await ctx.db.query("tenants").take(PLATFORM_MAX_TENANTS + 1);
    const tenants = tenantDocs.slice(0, PLATFORM_MAX_TENANTS);
    const tenantsSaturated = tenantDocs.length > PLATFORM_MAX_TENANTS;
    const userDocs = await ctx.db.query("users").take(PLATFORM_MAX_USERS + 1);
    const usersCount = Math.min(userDocs.length, PLATFORM_MAX_USERS);
    const usersSaturated = userDocs.length > PLATFORM_MAX_USERS;
    const rows = await Promise.all(
      tenants.map(async (t) => {
        const [agg, approved, recentLoans, errors] = await Promise.all([
          aggregateFigures(ctx, t._id),
          approvedByEnd(ctx, t._id, today, PLATFORM_MAX_PER_TENANT_READS),
          ctx.db
            .query("loans")
            .withIndex("by_tenant_created", (q) => q.eq("tenantId", t._id).gte("createdAt", since))
            .take(PLATFORM_MAX_PER_TENANT_READS),
          ctx.db
            .query("automationEvents")
            .withIndex("by_tenant_kind_created", (q) => q.eq("tenantId", t._id).eq("kind", "workflow_error").gte("createdAt", since))
            .take(PLATFORM_MAX_PER_TENANT_READS),
        ]);
        const { onLoan, overdue } = classifyApproved(approved, today);
        return { t, ...agg, onLoan, overdue, requests: recentLoans.length, errors: errors.length };
      }),
    );
    // Platform-wide reminder / workflow-error figures come from the kind index so tenant-less events count too.
    const [reminderEvents, errorEvents, lastReminder] = await Promise.all([
      ctx.db.query("automationEvents").withIndex("by_kind_created", (q) => q.eq("kind", "reminder").gte("createdAt", since)).take(PLATFORM_MAX_GLOBAL_EVENTS),
      ctx.db.query("automationEvents").withIndex("by_kind_created", (q) => q.eq("kind", "workflow_error").gte("createdAt", since)).take(PLATFORM_MAX_GLOBAL_EVENTS),
      ctx.db.query("automationEvents").withIndex("by_kind_created", (q) => q.eq("kind", "reminder")).order("desc").first(),
    ]);
    const totals = {
      activeMembers: 0,
      pendingMembers: 0,
      activeListings: 0,
      loans: { pending: 0, approved: 0, returned: 0, declined: 0, cancelled: 0 } as LoanCounts,
      onLoan: 0,
      overdue: 0,
      requestsLast7d: 0,
      remindersLast7d: reminderEvents.filter((e) => e.status === "sent").length,
      failedDeliveries: 0,
      workflowErrorsLast7d: errorEvents.length,
      lastReminderRunAt: lastReminder ? lastReminder.createdAt : null,
    };
    for (const r of rows) {
      totals.activeMembers += r.activeMembers;
      totals.pendingMembers += r.pendingMembers;
      totals.activeListings += r.activeListings;
      for (const s of LOAN_STATUSES) totals.loans[s] += r.loans[s];
      totals.onLoan += r.onLoan;
      totals.overdue += r.overdue;
      totals.requestsLast7d += r.requests;
      totals.failedDeliveries += r.failedDeliveries;
    }
    const perTenant = rows
      .map((r) => ({
        tenantId: r.t._id,
        slug: r.t.slug,
        name: r.t.name,
        activeMembers: r.activeMembers,
        overdue: r.overdue,
        failedDeliveries: r.failedDeliveries,
        workflowErrorsLast7d: r.errors,
      }))
      .sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name));
    return { tenants: tenants.length, tenantsSaturated, users: usersCount, usersSaturated, totals, perTenant };
  },
});

/**
 * Operator repair (internal only): clears one aggregate and re-inserts every row of its table,
 * tenant by tenant. Runs in a single transaction capped at REBUILD_MAX_DOCS rows: beyond that it
 * fails (and rolls back, leaving the aggregate untouched) rather than leaving it half-built.
 */
export const rebuildCounters = internalMutation({
  args: { table: v.union(v.literal("loans"), v.literal("tools"), v.literal("memberships"), v.literal("outbox")) },
  returns: v.null(),
  handler: async (ctx, { table }) => {
    const tenants = await ctx.db.query("tenants").take(PLATFORM_MAX_TENANTS * 5);
    let budget = REBUILD_MAX_DOCS;
    const spend = (n: number) => {
      budget -= n;
      if (budget < 0) throw appError("CONFLICT", `Rebuild of ${table} exceeds ${REBUILD_MAX_DOCS} rows in one run`);
    };
    const cap = REBUILD_MAX_DOCS + 1;
    switch (table) {
      case "loans":
        await loansByStatus.clearAll(ctx);
        for (const t of tenants) {
          const docs = await ctx.db.query("loans").withIndex("by_tenant_created", (q) => q.eq("tenantId", t._id)).take(cap);
          spend(docs.length);
          for (const d of docs) await loansByStatus.insert(ctx, d);
        }
        break;
      case "tools":
        await activeTools.clearAll(ctx);
        for (const t of tenants) {
          const docs = await ctx.db.query("tools").withIndex("by_tenant_owner", (q) => q.eq("tenantId", t._id)).take(cap);
          spend(docs.length);
          for (const d of docs) await activeTools.insert(ctx, d);
        }
        break;
      case "memberships":
        await membershipsByStatus.clearAll(ctx);
        for (const t of tenants) {
          const docs = await ctx.db.query("memberships").withIndex("by_tenant_status", (q) => q.eq("tenantId", t._id)).take(cap);
          spend(docs.length);
          for (const d of docs) await membershipsByStatus.insert(ctx, d);
        }
        break;
      case "outbox":
        await outboxByStatus.clearAll(ctx);
        for (const t of tenants) {
          const docs = await ctx.db.query("outbox").withIndex("by_tenant_status", (q) => q.eq("tenantId", t._id)).take(cap);
          spend(docs.length);
          for (const d of docs) await outboxByStatus.insert(ctx, d);
        }
        break;
    }
    return null;
  },
});
