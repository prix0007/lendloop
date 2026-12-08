"use client";
/**
 * Members management (task 12.2): role change (confirmed), Trusted Lender toggle, approve/reject
 * pending, remove. Lock-out CONFLICT errors surface as toasts via useAppMutation. Server enforces
 * authorisation; this UI is never the only guard.
 */
import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { MemberRow } from "@/convex/lib/views";
import type { TenantRole } from "@/convex/lib/validators";
import { TrustedLenderBadge } from "@/components/app/badges";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useTenant } from "@/components/app/tenant-context";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

function joined(ts: number) {
  return new Date(ts).toISOString().slice(0, 10);
}

function PendingRow({ tenantId, row }: { tenantId: Id<"tenants">; row: MemberRow }) {
  const approve = useAppMutation(api.members.approve, { success: "Member approved" });
  const reject = useAppMutation(api.members.reject, { success: "Request rejected" });
  const busy = approve.pending || reject.pending;
  return (
    <li className="flex items-center justify-between gap-3 rounded-lg border p-3">
      <span className="font-medium">{row.firstName}</span>
      <span className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => approve.run({ tenantId, membershipId: row.membershipId })}>
          Approve
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => reject.run({ tenantId, membershipId: row.membershipId })}>
          Reject
        </Button>
      </span>
    </li>
  );
}

function ActiveRow({ tenantId, row }: { tenantId: Id<"tenants">; row: MemberRow }) {
  const [confirmRole, setConfirmRole] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const setRole = useAppMutation(api.members.setRole, { success: "Role updated" });
  const setTrusted = useAppMutation(api.members.setTrustedLender, { success: "Trusted Lender updated" });
  const remove = useAppMutation(api.members.remove, { success: "Member removed" });
  const nextRole: TenantRole = row.role === "admin" ? "member" : "admin";
  const busy = setRole.pending || setTrusted.pending || remove.pending;

  return (
    <TableRow>
      <TableCell className="font-medium">
        {row.firstName} {row.trustedLender ? <TrustedLenderBadge /> : null}
      </TableCell>
      <TableCell>
        <Badge variant={row.role === "admin" ? "default" : "secondary"}>{row.role === "admin" ? "Admin" : "Member"}</Badge>
      </TableCell>
      <TableCell>{joined(row.joinedAt)}</TableCell>
      <TableCell>
        <span className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmRole(true)}>
            {row.role === "admin" ? `Demote ${row.firstName}` : `Promote ${row.firstName}`}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            aria-pressed={row.trustedLender}
            onClick={() => setTrusted.run({ tenantId, membershipId: row.membershipId, trusted: !row.trustedLender })}
          >
            {row.trustedLender ? `Remove trusted status for ${row.firstName}` : `Mark ${row.firstName} as trusted`}
          </Button>
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => setConfirmRemove(true)}>
            {`Remove ${row.firstName}`}
          </Button>
        </span>
        <ConfirmDialog
          open={confirmRole}
          onOpenChange={setConfirmRole}
          title={nextRole === "admin" ? `Make ${row.firstName} an admin?` : `Make ${row.firstName} a regular member?`}
          description={
            nextRole === "admin"
              ? "Admins can manage members, invites, listings and see the dashboard."
              : "They will immediately lose access to admin pages."
          }
          confirmLabel={nextRole === "admin" ? "Promote" : "Demote"}
          onConfirm={async () => {
            await setRole.run({ tenantId, membershipId: row.membershipId, role: nextRole });
          }}
        />
        <ConfirmDialog
          open={confirmRemove}
          onOpenChange={setConfirmRemove}
          title={`Remove ${row.firstName}?`}
          description="Their listings are withdrawn and their pending requests are cancelled."
          confirmLabel="Remove"
          destructive
          onConfirm={async () => {
            await remove.run({ tenantId, membershipId: row.membershipId });
          }}
        />
      </TableCell>
    </TableRow>
  );
}

export function MembersPanel() {
  const { tenantId } = useTenant();
  const members = useQuery(api.members.list, { tenantId });
  if (members === undefined) return <LoadingList rows={4} label="Loading members" />;

  const pending = members.filter((m) => m.status === "pending");
  const active = members.filter((m) => m.status === "active");
  return (
    <div className="flex flex-col gap-6">
      <section aria-label="Pending members" className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-muted-foreground">Pending approval ({pending.length})</h2>
        {pending.length === 0 ? (
          <EmptyState title="No pending members" />
        ) : (
          <ul className="flex flex-col gap-2">
            {pending.map((m) => (
              <PendingRow key={m.membershipId} tenantId={tenantId} row={m} />
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Active members" className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-muted-foreground">Members ({active.length})</h2>
        {active.length === 0 ? (
          <EmptyState title="No active members" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {active.map((m) => (
                <ActiveRow key={m.membershipId} tenantId={tenantId} row={m} />
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
