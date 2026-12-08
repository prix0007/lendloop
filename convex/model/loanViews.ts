/**
 * Owner: loans. Helper (no registered functions): builds LoanView DTOs.
 * Data minimisation (D21): first names only, never emails.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { isOverdue } from "../lib/dates";
import type { ActivityItem, LoanView } from "../lib/views";

/** Per-request memo so one list never reads the same user/tool twice. */
export function makeLookup(ctx: QueryCtx) {
  const users = new Map<Id<"users">, Promise<Doc<"users"> | null>>();
  const tools = new Map<Id<"tools">, Promise<Doc<"tools"> | null>>();
  return {
    firstName: async (id: Id<"users">): Promise<string> => {
      if (!users.has(id)) users.set(id, ctx.db.get("users", id));
      return (await users.get(id))?.firstName ?? "Former member";
    },
    toolName: async (id: Id<"tools">): Promise<string> => {
      if (!tools.has(id)) tools.set(id, ctx.db.get("tools", id));
      return (await tools.get(id))?.name ?? "Removed tool";
    },
  };
}

export type Lookup = ReturnType<typeof makeLookup>;

export function toActivityItem(e: Doc<"automationEvents">): ActivityItem {
  return {
    kind: e.kind,
    status: e.status,
    channel: e.channel ?? null,
    detail: e.detail ?? null,
    at: e.updatedAt,
  };
}

export async function toLoanView(ctx: QueryCtx, lookup: Lookup, loan: Doc<"loans">, today: string): Promise<LoanView> {
  const [toolName, ownerFirstName, borrowerFirstName, thread, last] = await Promise.all([
    lookup.toolName(loan.toolId),
    lookup.firstName(loan.ownerId),
    lookup.firstName(loan.borrowerId),
    ctx.db
      .query("conversations")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .first(),
    ctx.db
      .query("automationEvents")
      .withIndex("by_loan_created", (q) => q.eq("loanId", loan._id))
      .order("desc")
      .first(),
  ]);
  return {
    _id: loan._id,
    toolId: loan.toolId,
    toolName,
    ownerFirstName,
    borrowerFirstName,
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    overdue: isOverdue(loan, today),
    createdAt: loan.createdAt,
    decidedAt: loan.decidedAt ?? null,
    returnedAt: loan.returnedAt ?? null,
    conversationId: thread?._id ?? null,
    lastActivity: last ? toActivityItem(last) : null,
  };
}
