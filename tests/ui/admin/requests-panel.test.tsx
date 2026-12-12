/** Spec neighbourhood-requests: platform review panel. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RequestsPanel } from "@/components/platform/requests-panel";
import type { Id } from "@/convex/_generated/dataModel";
import { mutationSpy, queryResults, resetConvexMock } from "./convex-mock";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("convex/react", async () => (await import("./convex-mock")).convexReactMock);
afterEach(cleanup);

const row = {
  _id: "r1" as Id<"tenantRequests">,
  name: "Elm Row",
  slug: "elm-row",
  reason: "40 houses on our street",
  createdAt: Date.UTC(2026, 11, 1),
  requesterFirstName: "Asha",
  requesterEmail: "asha@example.com",
};

describe("requests panel", () => {
  beforeEach(() => {
    resetConvexMock();
    queryResults.set("tenantRequests:listPending", [row]);
    queryResults.set("tenantRequests:pendingCount", 1);
  });

  it("shows each request with the requester and a pending count", () => {
    render(<RequestsPanel />);
    expect(screen.getByText(/Requested by Asha \(asha@example\.com\)/)).toBeInTheDocument();
    expect(screen.getByText(/40 houses on our street/)).toBeInTheDocument();
    expect(screen.getByLabelText("1 request waiting for review")).toHaveTextContent("1");
  });

  it("approves after confirmation, passing the public catalog choice", async () => {
    render(<RequestsPanel />);
    fireEvent.click(screen.getByLabelText("Public catalog"));
    fireEvent.click(screen.getByRole("button", { name: "Approve Elm Row" }));
    fireEvent.click(await screen.findByRole("button", { name: "Approve and create" }));
    await waitFor(() =>
      expect(mutationSpy("tenantRequests:approve")).toHaveBeenCalledWith({ requestId: "r1", publicCatalog: true }),
    );
  });

  it("rejects with an optional reason", async () => {
    render(<RequestsPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Reject Elm Row" }));
    fireEvent.change(screen.getByLabelText(/Reason shown to Asha/), { target: { value: "Too broad" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm rejection" }));
    await waitFor(() =>
      expect(mutationSpy("tenantRequests:reject")).toHaveBeenCalledWith({ requestId: "r1", reason: "Too broad" }),
    );
  });

  it("shows an empty state when nothing is waiting", () => {
    queryResults.set("tenantRequests:listPending", []);
    queryResults.set("tenantRequests:pendingCount", 0);
    render(<RequestsPanel />);
    expect(screen.getByText("No requests waiting")).toBeInTheDocument();
  });
});
