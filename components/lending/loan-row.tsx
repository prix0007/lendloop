"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { LoanStatusBadge } from "@/components/app/badges";
import { useTenant } from "@/components/app/tenant-context";
import { buttonVariants } from "@/components/ui/button";
import { LoanActivity } from "@/components/loans/loan-activity";
import type { LoanView } from "@/convex/lib/views";

/** One loan (tool, dates, status, activity, chat link). `who` names the other party; `actions` are role-specific. */
export function LoanRow({ loan, who, actions }: { loan: LoanView; who: string; actions?: ReactNode }) {
  const { tenantId, href } = useTenant();
  return (
    <li className="flex flex-col gap-2 rounded-lg border p-4" data-testid="loan-row">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{loan.toolName}</p>
        <LoanStatusBadge status={loan.status} overdue={loan.overdue} />
      </div>
      <p className="text-sm text-muted-foreground">
        {loan.startDate} → {loan.endDate} · {who}
      </p>
      <LoanActivity tenantId={tenantId} loanId={loan._id} />
      <div className="flex flex-wrap items-center gap-2">
        {actions}
        {loan.conversationId ? (
          <Link
            href={`${href("/chat")}?c=${loan.conversationId}`}
            aria-label={`Open chat for ${loan.toolName}`}
            className={buttonVariants({ size: "sm", variant: "outline" })}
          >
            Open chat
          </Link>
        ) : null}
      </div>
    </li>
  );
}
