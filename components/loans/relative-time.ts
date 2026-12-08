import type { ActivityItem } from "@/convex/lib/views";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Pure relative-time formatter ("just now", "5 min ago", "3 h ago", "2 days ago"). Future times clamp to "just now". */
export function formatRelativeTime(at: number, now: number): string {
  const diff = now - at;
  if (!Number.isFinite(diff) || diff < MIN) return "just now";
  if (diff < HOUR) return `${Math.floor(diff / MIN)} min ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)} h ago`;
  const days = Math.floor(diff / DAY);
  if (days < 30) return days === 1 ? "1 day ago" : `${days} days ago`;
  return new Date(at).toISOString().slice(0, 10);
}

/** Human label for an automation activity item (no payload or personal data). */
export function activityLabel(item: Pick<ActivityItem, "kind" | "status">): string {
  const { kind, status } = item;
  if (kind === "notification") return status === "failed" ? "Notification failed" : "Owner notified";
  if (kind === "reminder") return status === "failed" ? "Reminder failed" : "Reminder sent";
  if (kind === "workflow_error") return "Automation error";
  if (status === "failed") return "Notification delivery failed";
  if (status === "pending") return "Notification delivery retrying";
  return "Notification delivered";
}

export function describeActivity(item: ActivityItem, now: number): string {
  return `${activityLabel(item)} · ${formatRelativeTime(item.at, now)}`;
}
