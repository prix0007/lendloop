"use client";
/** Automation failures (task 12.3): failed deliveries with re-queue, plus recorded workflow errors. */
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { FailedAutomation } from "@/convex/lib/views";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useTenant } from "@/components/app/tenant-context";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { Button } from "@/components/ui/button";
import { formatRelativeTime } from "@/components/loans/relative-time";
import { useNow } from "@/components/loans/use-now";

function RequeueButton({ tenantId, outboxId }: { tenantId: Id<"tenants">; outboxId: Id<"outbox"> }) {
  const requeue = useAppMutation(api.admin.requeueOutbox, { success: "Delivery re-queued" });
  return (
    <Button size="sm" variant="outline" disabled={requeue.pending} onClick={() => requeue.run({ tenantId, outboxId })}>
      Re-queue
    </Button>
  );
}

export function FailuresList({
  data,
  now,
}: {
  data: FailedAutomation;
  now: number;
}) {
  const empty = data.failedDeliveries.length === 0 && data.workflowErrors.length === 0;
  if (empty) return <EmptyState title="No automation failures" description="Everything has been delivered." />;
  return (
    <div className="flex flex-col gap-4">
      {data.failedDeliveries.length > 0 ? (
        <ul aria-label="Failed deliveries" className="flex flex-col gap-2">
          {data.failedDeliveries.map((d) => (
            <li key={d.outboxId} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">
                  {d.type} · {formatRelativeTime(d.createdAt, now)}
                </span>
                <span className="text-muted-foreground">
                  {d.attempts} attempts{d.lastError ? ` · ${d.lastError}` : ""}
                </span>
              </span>
              <RequeueButton tenantId={d.tenantId} outboxId={d.outboxId} />
            </li>
          ))}
        </ul>
      ) : null}
      {data.workflowErrors.length > 0 ? (
        <ul aria-label="Workflow errors" className="flex flex-col gap-2">
          {data.workflowErrors.map((e) => (
            <li key={e._id} className="rounded-lg border p-3 text-sm">
              <span className="font-medium">Workflow error · {formatRelativeTime(e.createdAt, now)}</span>
              {e.detail ? <p className="text-muted-foreground">{e.detail}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function FailuresPanel() {
  const { tenantId } = useTenant();
  const data = useQuery(api.admin.listFailedAutomation, { tenantId });
  const now = useNow();
  return (
    <section id="automation" aria-label="Automation failures" className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">Automation failures</h2>
      {data === undefined ? <LoadingList rows={2} label="Loading failures" /> : <FailuresList data={data} now={now} />}
    </section>
  );
}
