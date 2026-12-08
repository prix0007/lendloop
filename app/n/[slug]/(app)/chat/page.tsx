import { RoutePlaceholder } from "@/components/app/placeholder";

/** Owner: ui-chat (tasks 13.1–13.3). Supports ?c=<conversationId> to open a conversation. */
export default function ChatPage() {
  return <RoutePlaceholder route="/n/[slug]/chat" owner="ui-chat" />;
}
