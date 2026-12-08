"use client";
/**
 * Invite management (task 12.2). The plaintext token is returned ONCE by invites.create; we hold it
 * in component state only until dismissed and never store or log it. List rows never carry a token.
 */
import { useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { InviteRow } from "@/convex/lib/views";
import { LIMITS } from "@/convex/lib/validators";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useTenant } from "@/components/app/tenant-context";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "./native-select";

const date = (ts: number) => new Date(ts).toISOString().slice(0, 10);

function InviteItem({ tenantId, invite }: { tenantId: Id<"tenants">; invite: InviteRow }) {
  const [confirm, setConfirm] = useState(false);
  const revoke = useAppMutation(api.invites.revoke, { success: "Invite revoked" });
  const state = invite.revokedAt !== null ? "Revoked" : invite.active ? "Active" : "Expired or used up";
  return (
    <li className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
      <span className="flex flex-col gap-0.5">
        <span className="flex items-center gap-2">
          <Badge variant={invite.active ? "default" : "outline"}>{state}</Badge>
          {invite.requiresApproval ? <Badge variant="secondary">Requires approval</Badge> : null}
        </span>
        <span className="text-muted-foreground">
          Created {date(invite.createdAt)} · expires {date(invite.expiresAt)} · used {invite.uses}
          {invite.maxUses === null ? "" : ` of ${invite.maxUses}`}
        </span>
      </span>
      {invite.active ? (
        <>
          <Button size="sm" variant="outline" disabled={revoke.pending} onClick={() => setConfirm(true)}>
            Revoke invite
          </Button>
          <ConfirmDialog
            open={confirm}
            onOpenChange={setConfirm}
            title="Revoke this invite?"
            description="The link stops working immediately."
            confirmLabel="Revoke"
            destructive
            onConfirm={async () => {
              await revoke.run({ tenantId, inviteId: invite._id });
            }}
          />
        </>
      ) : null}
    </li>
  );
}

export function InvitesPanel() {
  const { tenantId } = useTenant();
  const invites = useQuery(api.invites.list, { tenantId });
  const create = useAppMutation(api.invites.create);
  const [ttlDays, setTtlDays] = useState(String(LIMITS.inviteMaxTtlDays));
  const [maxUses, setMaxUses] = useState("");
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const uses = maxUses.trim() === "" ? undefined : Number(maxUses);
    if (uses !== undefined && (!Number.isInteger(uses) || uses < 1)) {
      toast.error("Max uses must be a whole number of at least 1");
      return;
    }
    const res = await create.run({ tenantId, ttlDays: Number(ttlDays), maxUses: uses, requiresApproval });
    if (res) setLink(`${window.location.origin}/join/${res.token}`);
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Invite link copied");
    } catch {
      toast.error("Could not copy. Select the link and copy it manually.");
    }
  }

  return (
    <section aria-label="Invites" className="flex flex-col gap-4">
      <h2 className="text-lg font-medium">Invites</h2>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="invite-ttl">Valid for</Label>
          <NativeSelect id="invite-ttl" value={ttlDays} onChange={(e) => setTtlDays(e.target.value)}>
            {Array.from({ length: LIMITS.inviteMaxTtlDays }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {d} {d === 1 ? "day" : "days"}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="invite-max">Max uses (optional)</Label>
          <Input id="invite-max" inputMode="numeric" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} className="w-28" />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={requiresApproval} onChange={(e) => setRequiresApproval(e.target.checked)} />
          Require approval
        </label>
        <Button type="submit" disabled={create.pending}>
          Create invite
        </Button>
      </form>

      {link ? (
        <div role="status" className="flex flex-col gap-2 rounded-lg border border-primary/50 bg-muted p-3 text-sm">
          <p className="font-medium">Copy this link now. It will not be shown again.</p>
          <code className="break-all rounded bg-background p-2" data-testid="invite-link">
            {link}
          </code>
          <span className="flex gap-2">
            <Button size="sm" onClick={copy}>
              Copy link
            </Button>
            <Button size="sm" variant="outline" onClick={() => setLink(null)}>
              Done
            </Button>
          </span>
        </div>
      ) : null}

      {invites === undefined ? (
        <LoadingList rows={2} label="Loading invites" />
      ) : invites.length === 0 ? (
        <EmptyState title="No invites yet" description="Create an invite to bring neighbours in." />
      ) : (
        <ul className="flex flex-col gap-2">
          {invites.map((inv) => (
            <InviteItem key={inv._id} tenantId={tenantId} invite={inv} />
          ))}
        </ul>
      )}
    </section>
  );
}
