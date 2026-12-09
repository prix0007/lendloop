"use client";
/** Chat page body. Reads ?c=<conversationId> (deep link from loans) via useSearchParams (tasks 13.1–13.3). */
import { useCallback, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { useTenant } from "@/components/app/tenant-context";
import { ConversationList } from "@/components/chat/conversation-list";
import { ConversationView } from "@/components/chat/conversation-view";
import { ModerationQueue } from "@/components/chat/moderation-queue";
import { QueryBoundary } from "@/components/admin/admin-only";
import { EmptyState } from "@/components/app/states";

export function ChatPageClient() {
  const { isAdmin } = useTenant();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const selected = (params.get("c") || null) as Id<"conversations"> | null;
  const [tab, setTab] = useState<"chat" | "moderation">("chat");

  const select = useCallback(
    (id: Id<"conversations">) => router.replace(`${pathname}?c=${encodeURIComponent(id)}`),
    [router, pathname],
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl leading-tight font-semibold tracking-tight">Chat</h1>
          <p className="text-sm text-muted-foreground">Loan threads, the neighbourhood channel and direct messages.</p>
        </div>
        {isAdmin ? (
          <div className="flex gap-1" role="group" aria-label="Chat sections">
            <Button
              type="button"
              size="sm"
              variant={tab === "chat" ? "default" : "outline"}
              aria-pressed={tab === "chat"}
              onClick={() => setTab("chat")}
            >
              Conversations
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tab === "moderation" ? "default" : "outline"}
              aria-pressed={tab === "moderation"}
              onClick={() => setTab("moderation")}
            >
              Moderation
            </Button>
          </div>
        ) : null}
      </div>
      {tab === "moderation" && isAdmin ? (
        <ModerationQueue />
      ) : (
        <div className="grid gap-4 md:grid-cols-[18rem_1fr]">
          <QueryBoundary>
            <ConversationList selectedId={selected} onSelect={select} />
          </QueryBoundary>
          {selected ? (
            <QueryBoundary key={selected}>
              <ConversationView conversationId={selected} />
            </QueryBoundary>
          ) : (
            <EmptyState title="Select a conversation" />
          )}
        </div>
      )}
    </div>
  );
}
