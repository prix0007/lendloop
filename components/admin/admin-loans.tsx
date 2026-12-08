"use client";
/** Admin loans view (task 12.3): newest first, filter by status / overdue, paginated, per-loan activity. */
import { usePaginatedQuery } from "convex/react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { LOAN_STATUSES, type LoanStatus } from "@/convex/lib/validators";
import { LoanStatusBadge } from "@/components/app/badges";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useTenant } from "@/components/app/tenant-context";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { LoanActivity } from "@/components/loans/loan-activity";
import { NativeSelect } from "./native-select";

const PAGE_SIZE = 20;

function parseStatus(value: string | null): LoanStatus | "" {
  return (LOAN_STATUSES as readonly string[]).includes(value ?? "") ? (value as LoanStatus) : "";
}

export function AdminLoans() {
  const { tenantId } = useTenant();
  const params = useSearchParams();
  const [status, setStatus] = useState<LoanStatus | "">(() => parseStatus(params.get("status")));
  const [overdueOnly, setOverdueOnly] = useState(() => params.get("overdue") === "1");

  const { results, status: pageStatus, loadMore } = usePaginatedQuery(
    api.admin.listLoans,
    { tenantId, status: status === "" ? undefined : status, overdueOnly: overdueOnly ? true : undefined },
    { initialNumItems: PAGE_SIZE },
  );

  return (
    <section aria-label="Loans" className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">Loans</h2>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="loan-status">Status</Label>
          <NativeSelect id="loan-status" value={status} onChange={(e) => setStatus(parseStatus(e.target.value))}>
            <option value="">All</option>
            {LOAN_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s[0].toUpperCase() + s.slice(1)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} />
          Overdue only
        </label>
      </div>

      {pageStatus === "LoadingFirstPage" ? (
        <LoadingList rows={3} label="Loading loans" />
      ) : results.length === 0 ? (
        <EmptyState title="No loans match" />
      ) : (
        <ul className="flex flex-col gap-2">
          {results.map((loan) => (
            <li key={loan._id} className="flex flex-col gap-1 rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{loan.toolName}</span>
                <LoanStatusBadge status={loan.status} overdue={loan.overdue} />
              </div>
              <p className="text-muted-foreground">
                {loan.ownerFirstName} lends to {loan.borrowerFirstName} · {loan.startDate} to {loan.endDate}
              </p>
              <LoanActivity tenantId={tenantId} loanId={loan._id} />
            </li>
          ))}
        </ul>
      )}
      {pageStatus === "CanLoadMore" ? (
        <Button variant="outline" onClick={() => loadMore(PAGE_SIZE)} className="self-start">
          Load more
        </Button>
      ) : null}
    </section>
  );
}
