import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvitesPanel } from "@/components/admin/invites-panel";
import { MembersPanel } from "@/components/admin/members-panel";
import { AdminOnly } from "@/components/admin/admin-only";
import type { Id } from "@/convex/_generated/dataModel";
import type { InviteRow, MemberRow } from "@/convex/lib/views";
import { InTenant, mutationSpy, queryCalls, queryResults, resetConvexMock } from "./convex-mock";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("convex/react", async () => (await import("./convex-mock")).convexReactMock);
afterEach(cleanup);

const member = (over: Partial<MemberRow>): MemberRow => ({
  membershipId: "m1" as Id<"memberships">,
  userId: "u1" as Id<"users">,
  firstName: "Bo",
  role: "member",
  trustedLender: false,
  status: "active",
  joinedAt: Date.UTC(2026, 0, 5),
  ...over,
});

function renderMembers() {
  return render(
    <InTenant>
      <MembersPanel />
    </InTenant>,
  );
}

describe("members panel", () => {
  beforeEach(() => {
    resetConvexMock();
    toast.success.mockReset();
    toast.error.mockReset();
    queryResults.set("members:list", [
      member({}),
      member({ membershipId: "m2" as Id<"memberships">, firstName: "Ann", role: "admin", trustedLender: true }),
      member({ membershipId: "m3" as Id<"memberships">, firstName: "Cy", status: "pending" }),
    ]);
  });

  it("lists first name, role, trusted flag and join date", () => {
    renderMembers();
    expect(screen.getAllByText("2026-01-05", { selector: "td" })).toHaveLength(2);
    expect(screen.getByLabelText("Trusted Lender")).toBeInTheDocument();
    expect(screen.getByText("Admin")).toBeInTheDocument();
    expect(screen.getByText("Pending approval (1)")).toBeInTheDocument();
  });

  it("promotes only after confirmation", async () => {
    renderMembers();
    fireEvent.click(screen.getByRole("button", { name: "Promote Bo" }));
    expect(mutationSpy("members:setRole")).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Promote" }));
    await waitFor(() =>
      expect(mutationSpy("members:setRole")).toHaveBeenCalledWith({ tenantId: "tenant1", membershipId: "m1", role: "admin" }),
    );
  });

  it("demotes an admin after confirmation", async () => {
    renderMembers();
    fireEvent.click(screen.getByRole("button", { name: "Demote Ann" }));
    fireEvent.click(screen.getByRole("button", { name: "Demote" }));
    await waitFor(() =>
      expect(mutationSpy("members:setRole")).toHaveBeenCalledWith({ tenantId: "tenant1", membershipId: "m2", role: "member" }),
    );
  });

  it("shows a lock-out CONFLICT as an error toast", async () => {
    mutationSpy("members:setRole").mockRejectedValue(
      new ConvexError({ code: "CONFLICT", message: "A neighbourhood must keep an admin" }),
    );
    renderMembers();
    fireEvent.click(screen.getByRole("button", { name: "Demote Ann" }));
    fireEvent.click(screen.getByRole("button", { name: "Demote" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("A neighbourhood must keep an admin"));
  });

  it("toggles Trusted Lender", async () => {
    renderMembers();
    fireEvent.click(screen.getByRole("button", { name: "Mark Bo as trusted" }));
    await waitFor(() =>
      expect(mutationSpy("members:setTrustedLender")).toHaveBeenCalledWith({
        tenantId: "tenant1",
        membershipId: "m1",
        trusted: true,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove trusted status for Ann" }));
    await waitFor(() =>
      expect(mutationSpy("members:setTrustedLender")).toHaveBeenCalledWith({
        tenantId: "tenant1",
        membershipId: "m2",
        trusted: false,
      }),
    );
  });

  it("approves and rejects pending members", async () => {
    renderMembers();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() =>
      expect(mutationSpy("members:approve")).toHaveBeenCalledWith({ tenantId: "tenant1", membershipId: "m3" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    await waitFor(() =>
      expect(mutationSpy("members:reject")).toHaveBeenCalledWith({ tenantId: "tenant1", membershipId: "m3" }),
    );
  });

  it("removes a member only after a destructive confirmation", async () => {
    renderMembers();
    fireEvent.click(screen.getByRole("button", { name: "Remove Bo" }));
    expect(mutationSpy("members:remove")).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(mutationSpy("members:remove")).toHaveBeenCalledWith({ tenantId: "tenant1", membershipId: "m1" }),
    );
  });

  it("a plain member sees no management data and no members query runs", () => {
    render(
      <InTenant tenant={{ viewerRole: "member" }}>
        <AdminOnly>
          <MembersPanel />
        </AdminOnly>
      </InTenant>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("not authorised");
    expect(screen.queryByText("Bo")).not.toBeInTheDocument();
    expect(queryCalls).not.toContain("members:list");
  });
});

const invite = (over: Partial<InviteRow>): InviteRow => ({
  _id: "i1" as Id<"invites">,
  expiresAt: Date.UTC(2026, 5, 20),
  maxUses: 5,
  uses: 1,
  requiresApproval: true,
  revokedAt: null,
  createdAt: Date.UTC(2026, 5, 15),
  active: true,
  ...over,
});

describe("invites panel", () => {
  beforeEach(() => {
    resetConvexMock();
    toast.success.mockReset();
    toast.error.mockReset();
    queryResults.set("invites:list", [invite({}), invite({ _id: "i2" as Id<"invites">, active: false, revokedAt: 5 })]);
  });

  it("creates an invite, shows the link once with a copy button, then discards it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    mutationSpy("invites:create").mockResolvedValue({ inviteId: "i9", token: "tok_secret_123", expiresAt: 1 });

    render(
      <InTenant>
        <InvitesPanel />
      </InTenant>,
    );
    fireEvent.change(screen.getByLabelText("Max uses (optional)"), { target: { value: "3" } });
    fireEvent.click(screen.getByLabelText("Require approval"));
    fireEvent.click(screen.getByRole("button", { name: "Create invite" }));

    await waitFor(() => expect(screen.getByTestId("invite-link")).toHaveTextContent("/join/tok_secret_123"));
    expect(mutationSpy("invites:create")).toHaveBeenCalledWith({
      tenantId: "tenant1",
      ttlDays: 7,
      maxUses: 3,
      requiresApproval: true,
    });
    expect(screen.getByText(/will not be shown again/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("/join/tok_secret_123")));

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText(/tok_secret_123/)).not.toBeInTheDocument();
    // The list never contains a token.
    expect(document.body.textContent).not.toContain("tok_secret_123");
  });

  it("rejects a bad max-uses value client-side", () => {
    render(
      <InTenant>
        <InvitesPanel />
      </InTenant>,
    );
    fireEvent.change(screen.getByLabelText("Max uses (optional)"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Create invite" }));
    expect(toast.error).toHaveBeenCalled();
    expect(mutationSpy("invites:create")).not.toHaveBeenCalled();
  });

  it("revokes an active invite after confirmation; inactive ones have no revoke button", async () => {
    render(
      <InTenant>
        <InvitesPanel />
      </InTenant>,
    );
    expect(screen.getAllByRole("button", { name: "Revoke invite" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Revoke invite" }));
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    await waitFor(() =>
      expect(mutationSpy("invites:revoke")).toHaveBeenCalledWith({ tenantId: "tenant1", inviteId: "i1" }),
    );
  });
});
