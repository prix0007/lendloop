"use client";
/** Conversation list: channel, loan threads and DMs with per-conversation unread badges (task 13.1). */
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useTenant } from "@/components/app/tenant-context";
import { formatUnread } from "@/components/chat/unread-badge";
import { cn } from "@/lib/utils";

const KIND_LABEL = { channel: "Channel", loan: "Loan", dm: "Direct" } as const;

export function ConversationList({
  selectedId,
  onSelect,
}: {
  selectedId: Id<"conversations"> | null;
  onSelect: (id: Id<"conversations">) => void;
}) {
  const { tenantId } = useTenant();
  const rows = useQuery(api.chat.listConversations, { tenantId });

  if (rows === undefined) return <LoadingList label="Loading conversations" />;
  if (rows.length === 0)
    return <EmptyState title="No conversations yet" description="Loan threads and direct messages appear here." />;

  return (
    <ul aria-label="Conversations" className="flex flex-col gap-1">
      {rows.map((c) => (
        <li key={c._id}>
          <button
            type="button"
            onClick={() => onSelect(c._id)}
            aria-current={c._id === selectedId ? "true" : undefined}
            className={cn(
              "flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted",
              c._id === selectedId && "bg-muted",
            )}
          >
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{c.title}</span>
              <span className="text-xs text-muted-foreground">
                {KIND_LABEL[c.kind]}
                {c.readOnly ? " · read-only" : ""}
              </span>
            </span>
            {c.unread > 0 ? (
              <Badge variant="destructive" aria-label={`${formatUnread(c.unread)} unread`}>
                {formatUnread(c.unread)}
              </Badge>
            ) : null}
          </button>
        </li>
      ))}
    </ul>
  );
}
