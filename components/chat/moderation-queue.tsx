"use client";
/** Admin moderation queue: reported messages with a Hide action (task 13.3). */
import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { useTenant } from "@/components/app/tenant-context";

export function ModerationQueue() {
  const { tenantId, isAdmin } = useTenant();
  const rows = useQuery(api.chat.listReported, isAdmin ? { tenantId } : "skip");
  const hide = useAppMutation(api.chat.hide, { success: "Message hidden" });
  const [target, setTarget] = useState<Id<"messages"> | null>(null);

  if (!isAdmin) return null;
  if (rows === undefined) return <LoadingList label="Loading reported messages" />;
  if (rows.length === 0) return <EmptyState title="No reported messages" />;

  return (
    <>
      <ul aria-label="Reported messages" className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.messageId} className="flex items-start justify-between gap-3 rounded-lg border p-3">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">
                {r.authorFirstName} · {r.conversationKind} · <time>{new Date(r.createdAt).toLocaleString()}</time>
              </p>
              {r.hidden ? (
                <p className="text-sm italic text-muted-foreground">Message removed by a moderator</p>
              ) : (
                <p className="whitespace-pre-wrap break-words text-sm">{r.body}</p>
              )}
            </div>
            {r.hidden ? (
              <Badge variant="outline">Hidden</Badge>
            ) : (
              <Button type="button" variant="destructive" size="sm" onClick={() => setTarget(r.messageId)}>
                Hide
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(o) => !o && setTarget(null)}
        title="Hide this message?"
        description="Everyone in the conversation will see “Message removed by a moderator”. This is recorded in the audit log."
        confirmLabel="Hide"
        destructive
        onConfirm={async () => {
          if (target) await hide.run({ tenantId, messageId: target });
        }}
      />
    </>
  );
}
