/** Task 11.2: my listings create / edit / delete, empty state, toasts. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MyListings } from "@/components/lending/my-listings";
import { lastCall, resetState, state } from "./helpers";

vi.mock("convex/react", async () => (await import("./helpers")).convexReactMock());
vi.mock("@/components/app/tenant-context", async () => (await import("./helpers")).tenantMock());
vi.mock("sonner", async () => (await import("./helpers")).sonnerMock());

const mine = {
  _id: "t1",
  name: "Hedge trimmer",
  category: "garden",
  condition: "fair",
  description: "Petrol",
  ownerFirstName: "Me",
  ownerTrusted: false,
  isMine: true,
  availability: "available",
  onLoanUntil: null,
};

beforeEach(() => resetState());
afterEach(() => cleanup());

describe("my listings", () => {
  it("loads from listMine and shows loading then the empty state with an invitation", () => {
    render(<MyListings />);
    expect(screen.getByRole("status", { name: "Loading your listings" })).toBeInTheDocument();
    expect(state.queryCalls[0]).toEqual(["tools:listMine", { tenantId: "tenant1" }]);
    cleanup();
    state.queries["tools:listMine"] = [];
    render(<MyListings />);
    expect(screen.getByText("You haven't listed any tools yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "List your first tool" })).toBeInTheDocument();
  });

  it("creates a listing without sending any owner", async () => {
    state.queries["tools:listMine"] = [];
    state.mutations["tools:create"] = async () => "t9";
    render(<MyListings />);
    fireEvent.click(screen.getByRole("button", { name: "List your first tool" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "  Pressure washer  " } });
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "cleaning" } });
    fireEvent.change(screen.getByLabelText("Condition"), { target: { value: "new" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Karcher" } });
    fireEvent.click(screen.getByRole("button", { name: "Create listing" }));
    await waitFor(() => expect(state.toasts.success).toContain("Listing created"));
    expect(lastCall("tools:create")).toEqual({
      tenantId: "tenant1",
      name: "Pressure washer",
      category: "cleaning",
      condition: "new",
      description: "Karcher",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("blocks invalid fields client-side", () => {
    state.queries["tools:listMine"] = [];
    render(<MyListings />);
    fireEvent.click(screen.getByRole("button", { name: "List your first tool" }));
    fireEvent.click(screen.getByRole("button", { name: "Create listing" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Name must be 1–80 characters");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Create listing" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Description must be 1–500 characters");
    expect(state.mutationCalls).toHaveLength(0);
  });

  it("edits a listing prefilled with its values", async () => {
    state.queries["tools:listMine"] = [mine];
    state.mutations["tools:update"] = async () => null;
    render(<MyListings />);
    fireEvent.click(screen.getByRole("button", { name: "Edit Hedge trimmer" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Hedge trimmer");
    expect(screen.getByLabelText("Condition")).toHaveValue("fair");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Hedge cutter" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(state.toasts.success).toContain("Listing updated"));
    expect(lastCall("tools:update")).toMatchObject({ tenantId: "tenant1", toolId: "t1", name: "Hedge cutter" });
  });

  it("confirms before deleting, then deletes", async () => {
    state.queries["tools:listMine"] = [mine];
    state.mutations["tools:remove"] = async () => null;
    render(<MyListings />);
    fireEvent.click(screen.getByRole("button", { name: "Delete Hedge trimmer" }));
    expect(state.mutationCalls).toHaveLength(0);
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(() => expect(state.toasts.success).toContain("Listing deleted"));
    expect(lastCall("tools:remove")).toEqual({ tenantId: "tenant1", toolId: "t1" });
  });

  it("surfaces a CONFLICT when deletion is blocked by an active loan", async () => {
    state.queries["tools:listMine"] = [mine];
    state.mutations["tools:remove"] = async () => {
      throw new ConvexError({ code: "CONFLICT", message: "Tool is currently on loan" });
    };
    render(<MyListings />);
    fireEvent.click(screen.getByRole("button", { name: "Delete Hedge trimmer" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(() => expect(state.toasts.error).toContain("Tool is currently on loan"));
  });
});
