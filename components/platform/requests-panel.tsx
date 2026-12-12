"use client";
/** /platform: review neighbourhood requests (spec neighbourhood-requests). Platform admins only. */
import { useQuery } from "convex/react";
import { useId, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { PendingTenantRequest } from "@/convex/lib/views";
import { LIMITS } from "@/convex/lib/validators";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { CountBadge } from "@/components/app/count-badge";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

function RequestItem({ row }: { row: PendingTenantRequest }) {
  const ids = { pub: useId(), reason: useId() };
  const [publicCatalog, setPublicCatalog] = useState(false);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const approve = useAppMutation(api.tenantRequests.approve, { success: `${row.name} created` });
  const reject = useAppMutation(api.tenantRequests.reject, { success: "Request rejected" });
  const busy = approve.pending || reject.pending;

  return (
    <li className="flex flex-col gap-3 rounded-lg border p-4">
      <div className="flex flex-col gap-1">
        <span className="font-semibold">
          {row.name} <span className="font-normal text-muted-foreground">/{row.slug}</span>
        </span>
        <span className="text-sm text-muted-foreground">
          Requested by {row.requesterFirstName} ({row.requesterEmail}) on {dateFmt.format(row.createdAt)}
        </span>
        {row.reason ? <p className="text-sm">&ldquo;{row.reason}&rdquo;</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={ids.pub} className="flex items-center gap-2 text-sm">
          <input id={ids.pub} type="checkbox" checked={publicCatalog} onChange={(e) => setPublicCatalog(e.target.checked)} />
          Public catalog
        </label>
        <Button size="sm" disabled={busy} onClick={() => setConfirmApprove(true)}>
          {`Approve ${row.name}`}
        </Button>
        <Button size="sm" variant="outline" disabled={busy} aria-expanded={rejecting} onClick={() => setRejecting((r) => !r)}>
          {`Reject ${row.name}`}
        </Button>
      </div>
      {rejecting ? (
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            await reject.run({ requestId: row._id, reason: reason.trim() || undefined });
          }}
        >
          <div className="flex flex-1 flex-col gap-1">
            <label htmlFor={ids.reason} className="text-sm font-medium">
              Reason shown to {row.requesterFirstName} (optional)
            </label>
            <Input
              id={ids.reason}
              value={reason}
              maxLength={LIMITS.tenantRequestDecisionReason.max}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <Button type="submit" size="sm" variant="destructive" disabled={busy}>
            Confirm rejection
          </Button>
        </form>
      ) : null}
      <ConfirmDialog
        open={confirmApprove}
        onOpenChange={setConfirmApprove}
        title={`Create ${row.name}?`}
        description={`${row.requesterFirstName} becomes its admin. Public catalog: ${publicCatalog ? "on" : "off"}.`}
        confirmLabel="Approve and create"
        onConfirm={async () => {
          await approve.run({ requestId: row._id, publicCatalog });
        }}
      />
    </li>
  );
}

export function RequestsPanel() {
  const rows = useQuery(api.tenantRequests.listPending, {});
  const count = useQuery(api.tenantRequests.pendingCount, {});
  return (
    <section aria-labelledby="tenant-requests" className="flex flex-col gap-3">
      <h2 id="tenant-requests" className="flex items-center gap-2 text-lg font-semibold">
        Neighbourhood requests
        <CountBadge count={count} noun={(l) => `${l} ${l === "1" ? "request" : "requests"} waiting for review`} />
      </h2>
      {rows === undefined ? (
        <LoadingList rows={2} label="Loading requests" />
      ) : rows.length === 0 ? (
        <EmptyState title="No requests waiting" description="New neighbourhood requests will show up here." />
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => (
            <RequestItem key={r._id} row={r} />
          ))}
        </ul>
      )}
    </section>
  );
}
