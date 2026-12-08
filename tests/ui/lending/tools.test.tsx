/** Task 11.1: browse grid, badges, category filter, request dialog with date validation. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToolBrowser } from "@/components/lending/tool-browser";
import { addDays, todayUtc } from "@/convex/lib/dates";
import { lastCall, resetState, state } from "./helpers";

vi.mock("convex/react", async () => (await import("./helpers")).convexReactMock());
vi.mock("@/components/app/tenant-context", async () => (await import("./helpers")).tenantMock());
vi.mock("sonner", async () => (await import("./helpers")).sonnerMock());

type Tool = Record<string, unknown>;
const tool = (over: Tool = {}): Tool => ({
  _id: "t1",
  name: "Cordless drill",
  category: "power_tools",
  condition: "good",
  description: "18V with two batteries",
  ownerFirstName: "Ana",
  ownerTrusted: false,
  isMine: false,
  availability: "available",
  onLoanUntil: null,
  ...over,
});

beforeEach(() => resetState());
afterEach(() => cleanup());

describe("tools browse", () => {
  it("shows loading, then the empty state", () => {
    render(<ToolBrowser />);
    expect(screen.getByRole("status", { name: "Loading tools" })).toBeInTheDocument();
    cleanup();
    state.queries["tools:list"] = [];
    render(<ToolBrowser />);
    expect(screen.getByText("No tools here yet")).toBeInTheDocument();
  });

  it("shows Available, On loan until and Overdue", () => {
    state.queries["tools:list"] = [
      tool({ _id: "a", name: "Idle saw" }),
      tool({ _id: "b", name: "Busy ladder", availability: "on_loan", onLoanUntil: "2030-01-02" }),
      tool({ _id: "c", name: "Late mower", availability: "overdue", onLoanUntil: "2029-12-30" }),
    ];
    render(<ToolBrowser />);
    expect(screen.getByText("Available")).toBeInTheDocument();
    expect(screen.getByText("On loan until 2030-01-02")).toBeInTheDocument();
    expect(screen.getByText("Overdue")).toBeInTheDocument();
  });

  it("shows the Trusted Lender badge only for trusted owners and never an email", () => {
    state.queries["tools:list"] = [
      tool({ _id: "a", name: "Trusted tool", ownerTrusted: true }),
      tool({ _id: "b", name: "Plain tool" }),
    ];
    const { container } = render(<ToolBrowser />);
    expect(screen.getAllByLabelText("Trusted Lender")).toHaveLength(1);
    expect(container.textContent).not.toMatch(/@/);
  });

  it("renders user content as literal text", () => {
    state.queries["tools:list"] = [tool({ name: "<img src=x onerror=alert(1)>", description: "<script>x</script>" })];
    const { container } = render(<ToolBrowser />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText("<script>x</script>")).toBeInTheDocument();
  });

  it("filters by category through the query args", () => {
    state.queries["tools:list"] = [tool()];
    render(<ToolBrowser />);
    expect(state.queryCalls.at(-1)).toEqual(["tools:list", { tenantId: "tenant1", category: undefined }]);
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "garden" } });
    expect(state.queryCalls.at(-1)).toEqual(["tools:list", { tenantId: "tenant1", category: "garden" }]);
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "all" } });
    expect(state.queryCalls.at(-1)).toEqual(["tools:list", { tenantId: "tenant1", category: undefined }]);
  });

  it("offers no request button on your own tool", () => {
    state.queries["tools:list"] = [tool({ isMine: true })];
    render(<ToolBrowser />);
    expect(screen.queryByRole("button", { name: /Request/ })).toBeNull();
    expect(screen.getByText("Listed by you")).toBeInTheDocument();
  });
});

describe("request dialog", () => {
  function open() {
    state.queries["tools:list"] = [tool()];
    render(<ToolBrowser />);
    fireEvent.click(screen.getByRole("button", { name: "Request Cordless drill" }));
    return screen.getByRole("dialog");
  }
  const setDates = (start: string, end: string) => {
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: start } });
    fireEvent.change(screen.getByLabelText("End date"), { target: { value: end } });
  };

  it("rejects a start date in the past without calling the server", () => {
    open();
    setDates(addDays(todayUtc(), -1), todayUtc());
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Start date can't be in the past");
    expect(state.mutationCalls).toHaveLength(0);
  });

  it("rejects end before start", () => {
    open();
    setDates(addDays(todayUtc(), 3), addDays(todayUtc(), 2));
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(screen.getByRole("alert")).toHaveTextContent("End date must be on or after the start date");
    expect(state.mutationCalls).toHaveLength(0);
  });

  it("rejects a 31-day range and a start 91 days ahead", () => {
    open();
    setDates(todayUtc(), addDays(todayUtc(), 30));
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(screen.getByRole("alert")).toHaveTextContent("at most 30 days");
    setDates(addDays(todayUtc(), 91), addDays(todayUtc(), 92));
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(screen.getByRole("alert")).toHaveTextContent("at most 90 days ahead");
    expect(state.mutationCalls).toHaveLength(0);
  });

  it("submits a valid range, toasts, and closes", async () => {
    state.mutations["loans:request"] = async () => "loan1";
    open();
    const start = addDays(todayUtc(), 1);
    const end = addDays(todayUtc(), 3);
    setDates(start, end);
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(state.toasts.success).toContain("Request sent"));
    expect(lastCall("loans:request")).toEqual({ tenantId: "tenant1", toolId: "t1", startDate: start, endDate: end });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows the server error and keeps the dialog open", async () => {
    state.mutations["loans:request"] = async () => {
      throw new ConvexError({ code: "RATE_LIMITED", message: "Too many requests" });
    };
    const dialog = open();
    setDates(addDays(todayUtc(), 1), addDays(todayUtc(), 2));
    fireEvent.click(within(dialog).getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(state.toasts.error).toContain("Too many requests"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
