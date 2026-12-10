/** Specs public-catalog + tenancy (public pages). convex/react and Clerk are mocked. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const useQuery = vi.fn();
const auth = { isLoaded: true, isSignedIn: false };
vi.mock("convex/react", () => ({ useQuery: (...a: unknown[]) => useQuery(...a) }));
vi.mock("@/convex/_generated/api", () => ({
  api: {
    tenants: { listPublicTools: "listPublicTools", publicCatalog: "publicCatalog", myMemberships: "myMemberships" },
    users: { me: "me" },
  },
}));
vi.mock("@clerk/nextjs", () => ({
  useAuth: () => auth,
  SignInButton: ({ children }: { children: React.ReactNode }) => <div data-testid="signin">{children}</div>,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...p}>
      {children}
    </a>
  ),
}));

import LandingPage from "@/app/page";
import { PublicCatalog } from "@/components/tenancy/public-catalog";

afterEach(cleanup);
beforeEach(() => {
  useQuery.mockReset();
  auth.isLoaded = true;
  auth.isSignedIn = false;
});

describe("landing page", () => {
  it("shows brand, tagline and sign-in for anonymous visitors", () => {
    useQuery.mockReturnValue([{ name: "Drill", category: "tools" }]);
    render(<LandingPage />);
    expect(screen.getByText("LendLoop")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Borrow what you need. Lend what you don't." })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "How it works" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in to lend or borrow" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open LendLoop" })).not.toBeInTheDocument();
    expect(screen.getByText("Drill")).toBeInTheDocument();
  });

  it("links signed-in visitors to the last neighbourhood's tools page", () => {
    auth.isSignedIn = true;
    useQuery.mockImplementation((fn: string) =>
      fn === "me" ? { lastTenantSlug: "oak-street" } : [],
    );
    render(<LandingPage />);
    expect(screen.getByRole("link", { name: "Open LendLoop" })).toHaveAttribute("href", "/n/oak-street/tools");
    expect(screen.queryByRole("button", { name: "Sign in to lend or borrow" })).not.toBeInTheDocument();
  });

  it("links signed-in visitors without membership to /join", () => {
    auth.isSignedIn = true;
    useQuery.mockImplementation((fn: string) => (fn === "me" ? { lastTenantSlug: null } : []));
    render(<LandingPage />);
    expect(screen.getByRole("link", { name: "Open LendLoop" })).toHaveAttribute("href", "/join");
  });

  it("shows an empty state and a loading state", () => {
    useQuery.mockReturnValue([]);
    const { unmount } = render(<LandingPage />);
    expect(screen.getByText("No tools available right now")).toBeInTheDocument();
    unmount();
    useQuery.mockReturnValue(undefined);
    render(<LandingPage />);
    expect(screen.getByRole("status", { name: "Loading available tools" })).toBeInTheDocument();
  });

  it("renders hostile tool names as literal text", () => {
    useQuery.mockReturnValue([{ name: "<img src=x onerror=alert(1)>", category: "tools" }]);
    const { container } = render(<LandingPage />);
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });
});

describe("public catalog page", () => {
  it("renders the neighbourhood name and tools", () => {
    useQuery.mockReturnValue({ name: "Oak Street", tools: [{ name: "Ladder", category: "tools" }] });
    render(<PublicCatalog slug="oak-street" />);
    expect(screen.getByRole("heading", { name: "Oak Street" })).toBeInTheDocument();
    expect(screen.getByText("Ladder")).toBeInTheDocument();
    expect(useQuery).toHaveBeenCalledWith("publicCatalog", { slug: "oak-street" });
  });

  it("offers sign-in to visitors and an Open link to members", () => {
    useQuery.mockReturnValue({ name: "Oak Street", tools: [] });
    const a = render(<PublicCatalog slug="oak-street" />);
    expect(screen.getByRole("button", { name: "Sign in to borrow" })).toBeInTheDocument();
    a.unmount();
    auth.isSignedIn = true;
    useQuery.mockImplementation((ref: string) =>
      ref === "myMemberships"
        ? [{ tenantId: "t", slug: "oak-street", name: "Oak Street", role: "member", status: "active", trustedLender: false }]
        : { name: "Oak Street", tools: [] },
    );
    render(<PublicCatalog slug="oak-street" />);
    expect(screen.getByRole("link", { name: "Open Oak Street" })).toHaveAttribute("href", "/n/oak-street/tools");
  });

  it("points signed-in non-members to the join page", () => {
    auth.isSignedIn = true;
    useQuery.mockImplementation((ref: string) => (ref === "myMemberships" ? [] : { name: "Oak Street", tools: [] }));
    render(<PublicCatalog slug="oak-street" />);
    expect(screen.getByRole("link", { name: "Join with an invite" })).toHaveAttribute("href", "/join");
  });

  it("renders the same not-found page for private and unknown slugs (null)", () => {
    useQuery.mockReturnValue(null);
    const a = render(<PublicCatalog slug="private-one" />);
    const privateHtml = a.container.innerHTML;
    a.unmount();
    const b = render(<PublicCatalog slug="does-not-exist" />);
    expect(b.container.innerHTML).toBe(privateHtml);
    expect(screen.getByRole("alert")).toHaveTextContent("Neighbourhood not found");
  });
});
