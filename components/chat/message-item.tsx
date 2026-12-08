"use client";
/** One message. Bodies are rendered as React text children only (never HTML) (tasks 13.2/13.3). */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import type { MessageView } from "@/convex/lib/views";

export function MessageItem({
  message,
  onDelete,
  onReport,
}: {
  message: MessageView;
  onDelete: (m: MessageView) => void | Promise<void>;
  onReport: (m: MessageView) => void | Promise<void>;
}) {
  const [confirm, setConfirm] = useState<"delete" | "report" | null>(null);
  const time = new Date(message.createdAt).toLocaleString();

  if (message.state !== "visible") {
    return (
      <li className="text-sm italic text-muted-foreground">
        {message.state === "hidden" ? "Message removed by a moderator" : "Message deleted"}
      </li>
    );
  }

  return (
    <li className={message.isMine ? "flex flex-col items-end" : "flex flex-col items-start"}>
      <div className="max-w-[85%] rounded-lg border px-3 py-2">
        <p className="text-xs text-muted-foreground">
          {message.isMine ? "You" : message.authorFirstName} · <time>{time}</time>
        </p>
        <p className="whitespace-pre-wrap break-words text-sm" data-testid="message-body">
          {message.body}
        </p>
      </div>
      <div className="mt-1">
        {message.isMine ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => setConfirm("delete")}>
            Delete
          </Button>
        ) : (
          <Button type="button" variant="ghost" size="sm" onClick={() => setConfirm("report")}>
            Report
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Delete this message?"
        description="It will show as “Message deleted” for everyone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => onDelete(message)}
      />
      <ConfirmDialog
        open={confirm === "report"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Report this message?"
        description="Reporting lets this neighbourhood's admins read this conversation, including direct messages, so they can review it and remove the message if needed."
        confirmLabel="Report"
        onConfirm={() => onReport(message)}
      />
    </li>
  );
}
