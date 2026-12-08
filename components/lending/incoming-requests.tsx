"use client";
import { useQuery } from "convex/react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useTenant } from "@/components/app/tenant-context";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { LoanView } from "@/convex/lib/views";
import { LoanRow } from "./loan-row";

export function IncomingRequests() {
  const { tenantId } = useTenant();
  const incoming = useQuery(api.loans.listIncoming, { tenantId });
  const [declining, setDeclining] = useState<LoanView | null>(null);
  const approve = useAppMutation(api.loans.approve, { success: "Request approved" });
  const decline = useAppMutation(api.loans.decline, { success: "Request declined" });
  const markReturned = useAppMutation(api.loans.markReturned, { success: "Marked as returned" });

  if (incoming === undefined) return <LoadingList label="Loading incoming requests" />;
  if (incoming.pending.length + incoming.approved.length + incoming.closed.length === 0)
    return (
      <EmptyState
        title="No requests yet"
        description="When a neighbour asks to borrow one of your tools it will show up here."
      />
    );

  const who = (l: LoanView) => `Borrower: ${l.borrowerFirstName}`;

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="incoming-pending" className="flex flex-col gap-3">
        <h2 id="incoming-pending" className="text-lg font-semibold">
          Pending ({incoming.pending.length})
        </h2>
        {incoming.pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing waiting for a decision.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {incoming.pending.map((loan) => (
              <LoanRow
                key={loan._id}
                loan={loan}
                who={who(loan)}
                actions={
                  <>
                    <Button
                      size="sm"
                      aria-label={`Approve request for ${loan.toolName}`}
                      onClick={() => void approve.run({ tenantId, loanId: loan._id })}
                    >
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`Decline request for ${loan.toolName}`}
                      onClick={() => setDeclining(loan)}
                    >
                      Decline
                    </Button>
                  </>
                }
              />
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="incoming-approved" className="flex flex-col gap-3">
        <h2 id="incoming-approved" className="text-lg font-semibold">
          Approved ({incoming.approved.length})
        </h2>
        {incoming.approved.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tools currently out on loan.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {incoming.approved.map((loan) => (
              <LoanRow
                key={loan._id}
                loan={loan}
                who={who(loan)}
                actions={
                  <Button
                    size="sm"
                    aria-label={`Mark ${loan.toolName} returned`}
                    onClick={() => void markReturned.run({ tenantId, loanId: loan._id })}
                  >
                    Mark returned
                  </Button>
                }
              />
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="incoming-closed" className="flex flex-col gap-3">
        <h2 id="incoming-closed" className="text-lg font-semibold">
          Closed ({incoming.closed.length})
        </h2>
        {incoming.closed.length === 0 ? (
          <p className="text-sm text-muted-foreground">No closed requests.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {incoming.closed.map((loan) => (
              <LoanRow key={loan._id} loan={loan} who={who(loan)} />
            ))}
          </ul>
        )}
      </section>
      <ConfirmDialog
        open={declining !== null}
        onOpenChange={(open) => (open ? undefined : setDeclining(null))}
        title="Decline this request?"
        description={declining ? `${declining.borrowerFirstName} will be told you declined.` : undefined}
        confirmLabel="Decline"
        destructive
        onConfirm={async () => {
          if (declining) await decline.run({ tenantId, loanId: declining._id });
        }}
      />
    </div>
  );
}
