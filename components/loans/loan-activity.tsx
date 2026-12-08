"use client";
/**
 * Per-loan automation activity with relative times ("Reminder sent · 2 days ago").
 * Reads api.loans.activity (owner, borrower or admins only; the server enforces it).
 */
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { describeActivity } from "./relative-time";
import { useNow } from "./use-now";

export function LoanActivity({ tenantId, loanId }: { tenantId: Id<"tenants">; loanId: Id<"loans"> }) {
  const items = useQuery(api.loans.activity, { tenantId, loanId });
  const now = useNow();

  if (!items || items.length === 0) return null;
  return (
    <ul aria-label="Automation activity" className="flex flex-col gap-0.5 text-xs text-muted-foreground">
      {items.slice(0, 3).map((item, i) => (
        <li key={`${item.kind}-${item.at}-${i}`} className={item.status === "failed" ? "text-destructive" : undefined}>
          {describeActivity(item, now)}
        </li>
      ))}
    </ul>
  );
}
