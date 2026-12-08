import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activityLabel, describeActivity, formatRelativeTime } from "@/components/loans/relative-time";
import { LoanActivity } from "@/components/loans/loan-activity";
import type { Id } from "@/convex/_generated/dataModel";
import { convexReactMock, queryResults, resetConvexMock } from "./convex-mock";

afterEach(cleanup);

vi.mock("convex/react", async () => (await import("./convex-mock")).convexReactMock);

const NOW = Date.UTC(2026, 5, 15, 12, 0, 0);
const MIN = 60_000;
const H = 60 * MIN;
const D = 24 * H;

describe("formatRelativeTime", () => {
  it("formats seconds, minutes, hours and days", () => {
    expect(formatRelativeTime(NOW - 10_000, NOW)).toBe("just now");
    expect(formatRelativeTime(NOW - 5 * MIN, NOW)).toBe("5 min ago");
    expect(formatRelativeTime(NOW - 3 * H, NOW)).toBe("3 h ago");
    expect(formatRelativeTime(NOW - 1 * D, NOW)).toBe("1 day ago");
    expect(formatRelativeTime(NOW - 2 * D, NOW)).toBe("2 days ago");
  });
  it("clamps future times and falls back to a date after 30 days", () => {
    expect(formatRelativeTime(NOW + H, NOW)).toBe("just now");
    expect(formatRelativeTime(NOW - 60 * D, NOW)).toBe("2026-04-16");
    expect(formatRelativeTime(Number.NaN, NOW)).toBe("just now");
  });
  it("labels automation items", () => {
    expect(activityLabel({ kind: "reminder", status: "sent" })).toBe("Reminder sent");
    expect(activityLabel({ kind: "reminder", status: "failed" })).toBe("Reminder failed");
    expect(activityLabel({ kind: "notification", status: "sent" })).toBe("Owner notified");
    expect(activityLabel({ kind: "delivery", status: "pending" })).toBe("Notification delivery retrying");
    expect(activityLabel({ kind: "delivery", status: "failed" })).toBe("Notification delivery failed");
    expect(
      describeActivity({ kind: "reminder", status: "sent", channel: "mock", detail: null, at: NOW - 2 * D }, NOW),
    ).toBe("Reminder sent · 2 days ago");
  });
});

describe("LoanActivity", () => {
  beforeEach(() => {
    resetConvexMock();
    vi.useRealTimers();
  });

  it("renders recent activity with relative times", () => {
    queryResults.set("loans:activity", [
      { kind: "reminder", status: "sent", channel: "mock", detail: null, at: Date.now() - 2 * D },
      { kind: "delivery", status: "pending", channel: null, detail: null, at: Date.now() - 5 * MIN },
    ]);
    render(<LoanActivity tenantId={"t" as Id<"tenants">} loanId={"l" as Id<"loans">} />);
    expect(screen.getByText("Reminder sent · 2 days ago")).toBeInTheDocument();
    expect(screen.getByText("Notification delivery retrying · 5 min ago")).toBeInTheDocument();
  });

  it("renders nothing while loading or when empty", () => {
    const { container, rerender } = render(<LoanActivity tenantId={"t" as Id<"tenants">} loanId={"l" as Id<"loans">} />);
    expect(container).toBeEmptyDOMElement();
    queryResults.set("loans:activity", []);
    rerender(<LoanActivity tenantId={"t" as Id<"tenants">} loanId={"l2" as Id<"loans">} />);
    expect(container).toBeEmptyDOMElement();
    expect(convexReactMock).toBeDefined();
  });
});
