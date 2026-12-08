"use client";
/** Conversation view: live paginated messages, composer, report/delete, DM block (tasks 13.2–13.3). */
import { useEffect, useMemo } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingList } from "@/components/app/states";
import { useAppMutation } from "@/components/app/use-app-mutation";
import { useTenant } from "@/components/app/tenant-context";
import { Composer } from "@/components/chat/composer";
import { MessageItem } from "@/components/chat/message-item";
import { LIMITS } from "@/convex/lib/validators";

export function ConversationView({ conversationId }: { conversationId: Id<"conversations"> }) {
  const { tenantId } = useTenant();
  const rows = useQuery(api.chat.listConversations, { tenantId });
  const row = rows?.find((c) => c._id === conversationId) ?? null;
  const { results, status, loadMore } = usePaginatedQuery(
    api.chat.messages,
    { tenantId, conversationId },
    { initialNumItems: LIMITS.messagesPageSize },
  );
  const send = useAppMutation(api.chat.send);
  const markRead = useAppMutation(api.chat.markRead);
  const del = useAppMutation(api.chat.deleteOwn, { success: "Message deleted" });
  const report = useAppMutation(api.chat.report, {
    success: "Reported. Neighbourhood admins can now review this conversation.",
  });
  const block = useAppMutation(api.chat.block, { success: "Member blocked" });
  const unblock = useAppMutation(api.chat.unblock, { success: "Member unblocked" });

  const newestId = results[0]?._id;
  const unread = row?.unread ?? 0;
  const runMarkRead = markRead.run;
  useEffect(() => {
    if (unread > 0) void runMarkRead({ tenantId, conversationId });
  }, [unread, newestId, tenantId, conversationId, runMarkRead]);

  const ordered = useMemo(() => [...results].reverse(), [results]);

  if (status === "LoadingFirstPage") return <LoadingList label="Loading messages" />;

  const otherUserId = row?.kind === "dm" ? row.otherUserId : null;
  const disabledReason = row?.readOnly
    ? "This loan is closed, so the conversation is read-only."
    : row?.blocked
      ? "Direct messages are blocked between you and this member."
      : null;

  return (
    <section aria-label={row?.title ?? "Conversation"} className="flex min-h-96 flex-col gap-3">
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{row?.title ?? "Conversation"}</h2>
        {otherUserId ? (
          row?.blockedByMe ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={unblock.pending}
              onClick={() => void unblock.run({ tenantId, userId: otherUserId })}
            >
              Unblock
            </Button>
          ) : row?.blocked ? (
            <p className="text-sm text-muted-foreground">You can&apos;t message this person</p>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={block.pending}
              onClick={() => void block.run({ tenantId, userId: otherUserId })}
            >
              Block
            </Button>
          )
        ) : null}
      </header>
      {status === "CanLoadMore" || status === "LoadingMore" ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={status === "LoadingMore"}
          onClick={() => loadMore(LIMITS.messagesPageSize)}
        >
          Load earlier messages
        </Button>
      ) : null}
      {ordered.length === 0 ? (
        <EmptyState title="No messages yet" description="Say hello!" />
      ) : (
        <ul aria-label="Messages" aria-live="polite" className="flex flex-1 flex-col gap-3">
          {ordered.map((m) => (
            <MessageItem
              key={m._id}
              message={m}
              onDelete={async (msg) => void (await del.run({ tenantId, messageId: msg._id }))}
              onReport={async (msg) => void (await report.run({ tenantId, messageId: msg._id }))}
            />
          ))}
        </ul>
      )}
      <Composer
        disabledReason={disabledReason}
        pending={send.pending}
        onSend={async (body) => (await send.run({ tenantId, conversationId, body })) !== undefined}
      />
    </section>
  );
}
