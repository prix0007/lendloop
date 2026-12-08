"use client";
import { useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useTenant } from "@/components/app/tenant-context";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { Button, buttonVariants } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { LoanView } from "@/convex/lib/views";
import { LoanRow } from "./loan-row";

export function MyRequests() {
  const { tenantId, href } = useTenant();
  const loans = useQuery(api.loans.listMyRequests, { tenantId });
  const [cancelling, setCancelling] = useState<LoanView | null>(null);
  const cancel = useAppMutation(api.loans.cancel, { success: "Request cancelled" });

  if (loans === undefined) return <LoadingList label="Loading your requests" />;
  if (loans.length === 0)
    return (
      <EmptyState
        title="You haven't requested any tools yet"
        description="Browse the neighbourhood's tools and send a request."
        action={
          <Link href={href("/tools")} className={buttonVariants()}>
            Browse tools
          </Link>
        }
      />
    );

  return (
    <>
      <ul className="flex flex-col gap-3">
        {loans.map((loan) => (
          <LoanRow
            key={loan._id}
            loan={loan}
            who={`Owner: ${loan.ownerFirstName}`}
            actions={
              loan.status === "pending" ? (
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Cancel request for ${loan.toolName}`}
                  onClick={() => setCancelling(loan)}
                >
                  Cancel request
                </Button>
              ) : null
            }
          />
        ))}
      </ul>
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(open) => (open ? undefined : setCancelling(null))}
        title="Cancel this request?"
        description={cancelling ? `Your request for ${cancelling.toolName} will be withdrawn.` : undefined}
        confirmLabel="Cancel request"
        destructive
        onConfirm={async () => {
          if (cancelling) await cancel.run({ tenantId, loanId: cancelling._id });
        }}
      />
    </>
  );
}
