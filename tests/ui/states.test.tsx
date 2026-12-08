/** Wave 0 baseline: shared list-state primitives are accessible. */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EmptyState, ErrorState, LoadingList } from "@/components/app/states";

describe("list states", () => {
  it("announces loading politely", () => {
    render(<LoadingList label="Loading tools" />);
    expect(screen.getByRole("status", { name: "Loading tools" })).toBeInTheDocument();
  });

  it("renders the empty state with an action", () => {
    render(<EmptyState title="No tools yet" action={<button>List a tool</button>} />);
    expect(screen.getByText("No tools yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "List a tool" })).toBeInTheDocument();
  });

  it("renders errors as alerts with retry", () => {
    const retry = vi.fn();
    render(<ErrorState message="Couldn't load" retry={retry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load");
    screen.getByRole("button", { name: "Try again" }).click();
    expect(retry).toHaveBeenCalledOnce();
  });
});
