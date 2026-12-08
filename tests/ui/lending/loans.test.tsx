/** Task 11.3: my requests and incoming requests. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IncomingRequests } from "@/components/lending/incoming-requests";
import { MyRequests } from "@/components/lending/my-requests";
import { lastCall, resetState, state } from "./helpers";

vi.mock("convex/react", async () => (await import("./helpers")).convexReactMock());
vi.mock("@/components/app/tenant-context", async () => (await import("./helpers")).tenantMock());
vi.mock("@/components/loans/loan-activity", async () => (await import("./helpers")).loanActivityMock());
vi.mock("sonner", async () => (await import("./helpers")).sonnerMock());

const loan = (over: Record<string, unknown> = {}) => ({
  _id: "l1",
  toolId: "t1",
  toolName: "Cordless drill",
  ownerFirstName: "Ana",
  borrowerFirstName: "Ben",
  startDate: "2030-01-01",
  endDate: "2030-01-03",
  status: "pending",
  overdue: false,
  createdAt: 1,
  decidedAt: null,
  returnedAt: null,
  conversationId: "c1",
  lastActivity: null,
  ...over,
});

beforeEach(() => resetState());
afterEach(() => cleanup());

describe("my requests", () => {
  it("shows loading, empty, then rows with status, activity slot and chat link", () => {
    render(<MyRequests />);
    expect(screen.getByRole("status", { name: "Loading your requests" })).toBeInTheDocument();
    cleanup();
    state.queries["loans:listMyRequests"] = [];
    render(<MyRequests />);
    expect(screen.getByText("You haven't requested any tools yet")).toBeInTheDocument();
    cleanup();
    state.queries["loans:listMyRequests"] = [loan(), loan({ _id: "l2", status: "approved", conversationId: null })];
    render(<MyRequests />);
    expect(state.queryCalls.at(-1)).toEqual(["loans:listMyRequests", { tenantId: "tenant1" }]);
    expect(screen.getAllByTestId("loan-activity")).toHaveLength(2);
    expect(screen.getByText("Pending")).toBeInTheDocument();
    expect(screen.getByText("Approved")).toBeInTheDocument();
    const chat = screen.getAllByRole("link", { name: "Open chat for Cordless drill" });
    expect(chat).toHaveLength(1);
    expect(chat[0]).toHaveAttribute("href", "/n/oak/chat?c=c1");
  });

  it("offers cancel only on pending requests and confirms first", async () => {
    state.queries["loans:listMyRequests"] = [loan(), loan({ _id: "l2", status: "approved" })];
    state.mutations["loans:cancel"] = async () => null;
    render(<MyRequests />);
    expect(screen.getAllByRole("button", { name: /Cancel request for/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel request for Cordless drill" }));
    expect(state.mutationCalls).toHaveLength(0);
    const confirm = await screen.findAllByRole("button", { name: "Cancel request" });
    fireEvent.click(confirm[confirm.length - 1]);
    await waitFor(() => expect(state.toasts.success).toContain("Request cancelled"));
    expect(lastCall("loans:cancel")).toEqual({ tenantId: "tenant1", loanId: "l1" });
  });

  it("shows Overdue for overdue loans", () => {
    state.queries["loans:listMyRequests"] = [loan({ status: "approved", overdue: true })];
    render(<MyRequests />);
    expect(screen.getByText("Overdue")).toBeInTheDocument();
  });
});

describe("incoming requests", () => {
  const data = () => ({
    pending: [loan()],
    approved: [loan({ _id: "l2", status: "approved", toolName: "Ladder" })],
    closed: [loan({ _id: "l3", status: "declined", toolName: "Saw" })],
  });

  it("shows loading and the empty state", () => {
    render(<IncomingRequests />);
    expect(screen.getByRole("status", { name: "Loading incoming requests" })).toBeInTheDocument();
    cleanup();
    state.queries["loans:listIncoming"] = { pending: [], approved: [], closed: [] };
    render(<IncomingRequests />);
    expect(screen.getByText("No requests yet")).toBeInTheDocument();
  });

  it("groups by status with the right actions per group", () => {
    state.queries["loans:listIncoming"] = data();
    render(<IncomingRequests />);
    expect(screen.getByRole("heading", { name: "Pending (1)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Approved (1)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Closed (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve request for Cordless drill" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Decline request for Cordless drill" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark Ladder returned" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Saw/ })).toBeNull();
    expect(screen.getAllByTestId("loan-activity")).toHaveLength(3);
  });

  it("approves, and shows a CONFLICT message for an overlapping approval", async () => {
    state.queries["loans:listIncoming"] = data();
    state.mutations["loans:approve"] = async () => {
      throw new ConvexError({ code: "CONFLICT", message: "Dates overlap an approved loan" });
    };
    render(<IncomingRequests />);
    fireEvent.click(screen.getByRole("button", { name: "Approve request for Cordless drill" }));
    await waitFor(() => expect(state.toasts.error).toContain("Dates overlap an approved loan"));
    expect(lastCall("loans:approve")).toEqual({ tenantId: "tenant1", loanId: "l1" });
  });

  it("confirms before declining", async () => {
    state.queries["loans:listIncoming"] = data();
    state.mutations["loans:decline"] = async () => null;
    render(<IncomingRequests />);
    fireEvent.click(screen.getByRole("button", { name: "Decline request for Cordless drill" }));
    expect(state.mutationCalls).toHaveLength(0);
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    await waitFor(() => expect(state.toasts.success).toContain("Request declined"));
    expect(lastCall("loans:decline")).toEqual({ tenantId: "tenant1", loanId: "l1" });
  });

  it("marks an approved loan returned", async () => {
    state.queries["loans:listIncoming"] = data();
    state.mutations["loans:markReturned"] = async () => null;
    render(<IncomingRequests />);
    fireEvent.click(screen.getByRole("button", { name: "Mark Ladder returned" }));
    await waitFor(() => expect(state.toasts.success).toContain("Marked as returned"));
    expect(lastCall("loans:markReturned")).toEqual({ tenantId: "tenant1", loanId: "l2" });
  });
});
