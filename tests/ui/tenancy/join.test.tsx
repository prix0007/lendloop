/** Spec tenancy: invite redemption states, join page, switcher, leave. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const useQuery = vi.fn();
const convexAuth = { isAuthenticated: true, isLoading: false };
const mutations: Record<string, ReturnType<typeof vi.fn>> = {};
const replace = vi.fn();
const push = vi.fn();

vi.mock("convex/react", () => ({
  useQuery: (...a: unknown[]) => useQuery(...a),
  useConvexAuth: () => convexAuth,
  useMutation: (name: string) => mutations[name],
}));
vi.mock("@/convex/_generated/api", () => ({
  api: {
    tenants: { myMemberships: "myMemberships", setActiveTenant: "setActiveTenant" },
    invites: { redeem: "redeem" },
    members: { leave: "leave" },
    tenantRequests: { listMine: "listMine", submit: "submit", withdraw: "withdraw" },
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...p}>
      {children}
    </a>
  ),
}));

import { JoinPageContent, parseInviteToken } from "@/components/tenancy/join-page-content";
import { RedeemInvite } from "@/components/tenancy/redeem-invite";
import { NeighbourhoodSwitcher } from "@/components/tenancy/neighbourhood-switcher";

afterEach(cleanup);
beforeEach(() => {
  useQuery.mockReset();
  replace.mockReset();
  push.mockReset();
  convexAuth.isAuthenticated = true;
  convexAuth.isLoading = false;
  for (const k of ["redeem", "setActiveTenant", "leave"]) mutations[k] = vi.fn();
});

describe("RedeemInvite", () => {
  it("redeems once and navigates to the neighbourhood on success", async () => {
    mutations.redeem.mockResolvedValue({ status: "active", tenantSlug: "oak-street" });
    render(<RedeemInvite token="tok123" />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/n/oak-street/tools"));
    expect(mutations.redeem).toHaveBeenCalledTimes(1);
    expect(mutations.redeem).toHaveBeenCalledWith({ token: "tok123" });
  });

  it("treats already_member as success", async () => {
    mutations.redeem.mockResolvedValue({ status: "already_member", tenantSlug: "oak-street" });
    render(<RedeemInvite token="t" />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/n/oak-street/tools"));
  });

  it("shows the pending state when approval is required", async () => {
    mutations.redeem.mockResolvedValue({ status: "pending", tenantSlug: "oak-street" });
    render(<RedeemInvite token="t" />);
    expect(await screen.findByText("Request sent")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByText(/oak/i)).not.toBeInTheDocument();
  });

  it("shows a generic invalid message on failure without naming a neighbourhood", async () => {
    mutations.redeem.mockRejectedValue(new Error("nope"));
    render(<RedeemInvite token="t" />);
    expect(await screen.findByText("Invite not valid")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows the generic invalid state for status invalid", async () => {
    mutations.redeem.mockResolvedValue({ status: "invalid", tenantSlug: "" });
    render(<RedeemInvite token="t" />);
    expect(await screen.findByText("Invite not valid")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("does not redeem when unauthenticated", () => {
    convexAuth.isAuthenticated = false;
    render(<RedeemInvite token="t" />);
    expect(mutations.redeem).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeInTheDocument();
  });
});

describe("JoinPageContent", () => {
  it("explains how to join with an invite when there are no memberships", () => {
    useQuery.mockReturnValue([]);
    render(<JoinPageContent />);
    expect(screen.getByRole("heading", { name: "Join a neighbourhood" })).toBeInTheDocument();
    expect(screen.getByText(/open the invite link a neighbourhood admin shared/)).toBeInTheDocument();
    expect(screen.getByLabelText("Have an invite link?")).toBeInTheDocument();
  });

  it("accepts a pasted invite link or a bare token and rejects anything else", () => {
    expect(parseInviteToken("http://localhost:3000/join/abc_DEF-123")).toBe("abc_DEF-123");
    expect(parseInviteToken("  abc_DEF-123  ")).toBe("abc_DEF-123");
    expect(parseInviteToken("https://x.test/join/tok?utm=1")).toBe("tok");
    expect(parseInviteToken("")).toBeNull();
    expect(parseInviteToken("not a token!")).toBeNull();
  });

  it("opens the invite page from a pasted link", async () => {
    useQuery.mockReturnValue([]);
    render(<JoinPageContent />);
    const input = screen.getByLabelText("Have an invite link?");
    fireEvent.change(input, { target: { value: "http://localhost:3000/join/tok123" } });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(push).toHaveBeenCalledWith("/join/tok123");
  });

  it("explains a bad paste without navigating", () => {
    useQuery.mockReturnValue([]);
    render(<JoinPageContent />);
    fireEvent.change(screen.getByLabelText("Have an invite link?"), { target: { value: "hello there" } });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(screen.getByRole("alert")).toHaveTextContent("doesn't look like an invite link");
    expect(push).not.toHaveBeenCalled();
  });

  it("lists active and pending memberships", () => {
    const list = [
      { tenantId: "a", slug: "a-slug", name: "Alpha", role: "member", status: "active", trustedLender: false },
      { tenantId: "b", slug: "b-slug", name: "Beta", role: "member", status: "pending", trustedLender: false },
    ];
    useQuery.mockImplementation((ref: string) => (ref === "listMine" ? [] : list));
    render(<JoinPageContent />);
    expect(screen.getByRole("link", { name: "Alpha" })).toHaveAttribute("href", "/n/a-slug/tools");
    expect(screen.getByText("Beta")).toBeInTheDocument();
  });
});

describe("NeighbourhoodSwitcher", () => {
  const memberships = [
    { tenantId: "a", slug: "a-slug", name: "Alpha", role: "admin", status: "active", trustedLender: false },
    { tenantId: "b", slug: "b-slug", name: "Beta", role: "member", status: "active", trustedLender: false },
  ];

  it("lists both neighbourhoods and switches", async () => {
    useQuery.mockReturnValue(memberships);
    mutations.setActiveTenant.mockResolvedValue(null);
    render(<NeighbourhoodSwitcher currentSlug="a-slug" />);
    await click(screen.getByRole("button", { name: "Switch neighbourhood" }));
    expect(await screen.findByText("Alpha (current)")).toBeInTheDocument();
    await click(screen.getByText("Beta"));
    await waitFor(() => expect(mutations.setActiveTenant).toHaveBeenCalledWith({ tenantId: "b" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/n/b-slug/tools"));
  });

  it("asks for confirmation before leaving, then leaves", async () => {
    useQuery.mockReturnValue(memberships);
    mutations.leave.mockResolvedValue(null);
    render(<NeighbourhoodSwitcher currentSlug="b-slug" />);
    await click(screen.getByRole("button", { name: "Switch neighbourhood" }));
    await click(await screen.findByText("Leave neighbourhood"));
    expect(mutations.leave).not.toHaveBeenCalled();
    await click(await screen.findByRole("button", { name: "Leave" }));
    await waitFor(() => expect(mutations.leave).toHaveBeenCalledWith({ tenantId: "b" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/join"));
  });

  it("does not navigate when leaving fails (e.g. last admin)", async () => {
    useQuery.mockReturnValue(memberships);
    mutations.leave.mockRejectedValue(new Error("CONFLICT"));
    render(<NeighbourhoodSwitcher currentSlug="a-slug" />);
    await click(screen.getByRole("button", { name: "Switch neighbourhood" }));
    await click(await screen.findByText("Leave neighbourhood"));
    await click(await screen.findByRole("button", { name: "Leave" }));
    await waitFor(() => expect(mutations.leave).toHaveBeenCalled());
    expect(replace).not.toHaveBeenCalled();
  });
});

/** Base UI menus open on pointer down; fire the full sequence. */
async function click(el: HTMLElement) {
  fireEvent.pointerDown(el);
  fireEvent.mouseDown(el);
  fireEvent.pointerUp(el);
  fireEvent.mouseUp(el);
  fireEvent.click(el);
}
