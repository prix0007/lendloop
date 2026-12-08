"use client";
/** Total unread chat badge for the app shell navigation (task 13.1). Props are frozen. Renders nothing at 0. */
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";

export function formatUnread(n: number): string {
  return n > 99 ? "99+" : String(n);
}

export function UnreadBadge({ tenantId }: { tenantId: Id<"tenants"> }) {
  const total = useQuery(api.chat.unreadTotal, { tenantId });
  if (!total || total <= 0) return null;
  return (
    <Badge variant="destructive" aria-label={`${formatUnread(total)} unread messages`}>
      {formatUnread(total)}
    </Badge>
  );
}
