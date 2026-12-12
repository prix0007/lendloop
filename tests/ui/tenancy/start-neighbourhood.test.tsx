/** Spec neighbourhood-requests: the /join request card. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const useQuery = vi.fn();
const mutations: Record<string, ReturnType<typeof vi.fn>> = { submit: vi.fn(), withdraw: vi.fn() };
vi.mock("convex/react", () => ({
  useQuery: (...a: unknown[]) => useQuery(...a),
  useMutation: (name: string) => mutations[name],
}));
vi.mock("@/convex/_generated/api", () => ({
  api: { tenantRequests: { listMine: "listMine", submit: "submit", withdraw: "withdraw" } },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...p}>
      {children}
    </a>
  ),
}));

import { StartNeighbourhood, slugify } from "@/components/tenancy/start-neighbourhood";

afterEach(cleanup);
beforeEach(() => {
  useQuery.mockReset();
  mutations.submit.mockReset();
  mutations.withdraw.mockReset();
});

const base = { _id: "r1", name: "Elm Row", slug: "elm-row", createdAt: 1 };

describe("slugify", () => {
  it("turns names into valid addresses", () => {
    expect(slugify("Elm Row, North!")).toBe("elm-row-north");
    expect(slugify("  Café  Street ")).toBe("cafe-street");
    expect(slugify("x".repeat(60))).toHaveLength(40);
  });
});

describe("StartNeighbourhood", () => {
  it("submits a request with an address derived from the name", async () => {
    useQuery.mockReturnValue([]);
    mutations.submit.mockResolvedValue("r1");
    render(<StartNeighbourhood />);
    fireEvent.click(screen.getByRole("button", { name: "Request a neighbourhood" }));
    fireEvent.change(screen.getByLabelText("Neighbourhood name"), { target: { value: "Elm Row" } });
    expect(screen.getByLabelText("Address")).toHaveValue("elm-row");
    fireEvent.change(screen.getByLabelText(/Why this neighbourhood/), { target: { value: "40 houses" } });
    fireEvent.click(screen.getByRole("button", { name: "Send for review" }));
    await waitFor(() =>
      expect(mutations.submit).toHaveBeenCalledWith({ name: "Elm Row", slug: "elm-row", reason: "40 houses" }),
    );
  });

  it("shows a pending request with a withdraw action and no form", () => {
    useQuery.mockReturnValue([{ ...base, status: "pending" }]);
    render(<StartNeighbourhood />);
    expect(screen.getByText("Elm Row is waiting for review")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Withdraw request" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Request a neighbourhood" })).toBeNull();
  });

  it("links to an approved neighbourhood", () => {
    useQuery.mockReturnValue([{ ...base, status: "approved", tenantSlug: "elm-row" }]);
    render(<StartNeighbourhood />);
    expect(screen.getByRole("link", { name: "Open Elm Row" })).toHaveAttribute("href", "/n/elm-row/tools");
  });

  it("shows the rejection reason and lets the user ask again", () => {
    useQuery.mockReturnValue([{ ...base, status: "rejected", decisionReason: "Use the full street name" }]);
    render(<StartNeighbourhood />);
    expect(screen.getByText(/Use the full street name/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Request a neighbourhood" })).toBeInTheDocument();
  });
});
