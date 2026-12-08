import { Suspense } from "react";
import { LoadingList } from "@/components/app/states";
import { ChatPageClient } from "@/components/chat/chat-page-client";

/** Owner: ui-chat (tasks 13.1–13.3). Supports ?c=<conversationId>; useSearchParams lives under Suspense. */
export default function ChatPage() {
  return (
    <Suspense fallback={<LoadingList label="Loading chat" />}>
      <ChatPageClient />
    </Suspense>
  );
}
