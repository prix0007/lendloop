import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminLoans } from "@/components/admin/admin-loans";
import { AuditLog, formatAuditMetadata } from "@/components/admin/audit-log";
import { FailuresList, FailuresPanel } from "@/components/admin/failures-panel";
import { ListingsModeration } from "@/components/admin/remove-listing";
import type { Id } from "@/convex/_generated/dataModel";
import {
  InTenant,
  loadMore,
  mutationSpy,
  paginated,
  queryResults,
  resetConvexMock,
} from "./convex-mock";

const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => nav.params }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("convex/react", async () => (await import("./convex-mock")).convexReactMock);
afterEach(cleanup);

const loan = (over: Record<string, unknown> = {}) => ({
  _id: "l1" as Id<"loans">,
  toolName: "Drill",
  ownerFirstName: "Ann",
  borrowerFirstName: "Bo",
  startDate: "2026-06-01",
  endDate: "2026-06-05",
  status: "approved",
  overdue: true,
  createdAt: 1,
  ...over,
});

describe("admin loans", () => {
  beforeEach(() => {
    resetConvexMock();
    nav.params = new URLSearchParams();
    queryResults.set("loans:activity", []);
  });

  it("lists loans with an overdue flag and load more", () => {
    paginated.set("admin:listLoans", { results: [loan(), loan({ _id: "l2", toolName: "Saw", overdue: false })], status: "CanLoadMore" });
    render(
      <InTenant>
        <AdminLoans />
      </InTenant>,
    );
    expect(screen.getByText("Drill")).toBeInTheDocument();
    expect(screen.getByText("Overdue")).toBeInTheDocument();
    expect(screen.getAllByText(/Ann lends to Bo/, { selector: "p" })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(loadMore).toHaveBeenCalledWith(20);
  });

  it("applies the drill-down filter from the URL", () => {
    nav.params = new URLSearchParams("status=approved&overdue=1");
    paginated.set("admin:listLoans", { results: [], status: "Exhausted" });
    render(
      <InTenant>
        <AdminLoans />
      </InTenant>,
    );
    expect(screen.getByLabelText("Status")).toHaveValue("approved");
    expect(screen.getByLabelText("Overdue only")).toBeChecked();
    expect(screen.getByText("No loans match")).toBeInTheDocument();
  });

  it("ignores an invalid status in the URL", () => {
    nav.params = new URLSearchParams("status=<script>");
    paginated.set("admin:listLoans", { results: [], status: "Exhausted" });
    render(
      <InTenant>
        <AdminLoans />
      </InTenant>,
    );
    expect(screen.getByLabelText("Status")).toHaveValue("");
  });
});

describe("failures panel", () => {
  beforeEach(() => resetConvexMock());
  const data = {
    failedDeliveries: [
      {
        outboxId: "o1" as Id<"outbox">,
        tenantId: "tenant1" as Id<"tenants">,
        loanId: "l1" as Id<"loans">,
        type: "loan.requested",
        attempts: 6,
        lastError: "HTTP 503",
        createdAt: Date.now() - 3_600_000,
      },
    ],
    workflowErrors: [{ _id: "w1" as Id<"automationEvents">, tenantId: null, detail: "node failed", createdAt: Date.now() }],
  };

  it("shows failures and re-queues", async () => {
    queryResults.set("admin:listFailedAutomation", data);
    render(
      <InTenant>
        <FailuresPanel />
      </InTenant>,
    );
    expect(screen.getByText(/loan.requested/)).toBeInTheDocument();
    expect(screen.getByText(/HTTP 503/)).toBeInTheDocument();
    expect(screen.getByText(/node failed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Re-queue" }));
    await waitFor(() =>
      expect(mutationSpy("admin:requeueOutbox")).toHaveBeenCalledWith({ tenantId: "tenant1", outboxId: "o1" }),
    );
  });

  it("shows an empty state when nothing failed", () => {
    render(<FailuresList data={{ failedDeliveries: [], workflowErrors: [] }} now={Date.now()} />);
    expect(screen.getByText("No automation failures")).toBeInTheDocument();
  });
});

describe("audit log", () => {
  beforeEach(() => resetConvexMock());

  it("renders newest-first rows, system actor and truncated metadata", () => {
    paginated.set("admin:auditLog", {
      status: "Exhausted",
      results: [
        { _id: "a1", tenantId: "tenant1", actorFirstName: "Ann", action: "member.role_changed", targetType: "membership", targetId: "m1", metadata: { from: "member", to: "admin" }, at: Date.UTC(2026, 5, 15, 10, 30) },
        { _id: "a2", tenantId: "tenant1", actorFirstName: null, action: "reminder.run", targetType: "loan", targetId: "l1", metadata: null, at: 1 },
      ],
    });
    render(
      <InTenant>
        <AuditLog />
      </InTenant>,
    );
    expect(screen.getByText("member.role_changed")).toBeInTheDocument();
    expect(screen.getByText("2026-06-15 10:30:00")).toBeInTheDocument();
    expect(screen.getByText("system")).toBeInTheDocument();
    expect(screen.getByText('{"from":"member","to":"admin"}')).toBeInTheDocument();
  });

  it("formats metadata defensively", () => {
    expect(formatAuditMetadata(null)).toBe("");
    expect(formatAuditMetadata("x".repeat(300))).toHaveLength(201);
  });

  it("shows empty state", () => {
    paginated.set("admin:auditLog", { status: "Exhausted", results: [] });
    render(
      <InTenant>
        <AuditLog />
      </InTenant>,
    );
    expect(screen.getByText("No audit entries yet")).toBeInTheDocument();
  });
});

describe("remove listing", () => {
  beforeEach(() => {
    resetConvexMock();
    queryResults.set("tools:list", [
      { _id: "t1", name: "Drill", category: "power_tools", condition: "good", description: "d", ownerFirstName: "Ann", ownerTrusted: false, isMine: false, availability: "available", onLoanUntil: null },
    ]);
  });

  it("requires a reason before removal", async () => {
    render(
      <InTenant>
        <ListingsModeration />
      </InTenant>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove Drill" }));
    const submit = screen.getByRole("button", { name: "Remove listing" });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "   " } });
    expect(submit).toBeDisabled();
    expect(mutationSpy("admin:removeListing")).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Unsafe item" } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() =>
      expect(mutationSpy("admin:removeListing")).toHaveBeenCalledWith({
        tenantId: "tenant1",
        toolId: "t1",
        reason: "Unsafe item",
      }),
    );
  });
});
