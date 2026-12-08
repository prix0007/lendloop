"use client";
/** Admin removal of any listing with a required reason of 1-200 characters (task 12.3). */
import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { LIMITS } from "@/convex/lib/validators";
import { CATEGORY_LABEL } from "@/components/app/badges";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useTenant } from "@/components/app/tenant-context";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function RemoveListingDialog({
  tenantId,
  toolId,
  toolName,
  open,
  onOpenChange,
}: {
  tenantId: Id<"tenants">;
  toolId: Id<"tools">;
  toolName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [reason, setReason] = useState("");
  const remove = useAppMutation(api.admin.removeListing, { success: "Listing removed" });
  const trimmed = reason.trim();
  const valid = trimmed.length >= LIMITS.removalReason.min && trimmed.length <= LIMITS.removalReason.max;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    const res = await remove.run({ tenantId, toolId, reason: trimmed });
    if (res !== undefined) {
      setReason("");
      onOpenChange(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{`Remove “${toolName}”?`}</DialogTitle>
            <DialogDescription>
              The listing disappears from browse views and its pending requests are declined. The reason is recorded.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`reason-${toolId}`}>Reason</Label>
            <Textarea
              id={`reason-${toolId}`}
              value={reason}
              maxLength={LIMITS.removalReason.max}
              onChange={(e) => setReason(e.target.value)}
              required
            />
            <span className="text-xs text-muted-foreground">
              {trimmed.length}/{LIMITS.removalReason.max}
            </span>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={!valid || remove.pending}>
              Remove listing
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ListingsModeration() {
  const { tenantId } = useTenant();
  const tools = useQuery(api.tools.list, { tenantId });
  const [target, setTarget] = useState<{ id: Id<"tools">; name: string } | null>(null);

  return (
    <section aria-label="Listings" className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">Listings</h2>
      {tools === undefined ? (
        <LoadingList rows={3} label="Loading listings" />
      ) : tools.length === 0 ? (
        <EmptyState title="No active listings" />
      ) : (
        <ul className="flex flex-col gap-2">
          {tools.map((t) => (
            <li key={t._id} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
              <span>
                <span className="font-medium">{t.name}</span>{" "}
                <span className="text-muted-foreground">
                  {CATEGORY_LABEL[t.category] ?? t.category} · {t.ownerFirstName}
                </span>
              </span>
              <Button size="sm" variant="destructive" onClick={() => setTarget({ id: t._id, name: t.name })}>
                {`Remove ${t.name}`}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {target ? (
        <RemoveListingDialog
          key={target.id}
          tenantId={tenantId}
          toolId={target.id}
          toolName={target.name}
          open
          onOpenChange={(o) => {
            if (!o) setTarget(null);
          }}
        />
      ) : null}
    </section>
  );
}
