import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlatformAdminsPanel, TenantsPanel } from "@/components/platform/tenants-panel";
import type { Id } from "@/convex/_generated/dataModel";
import { mutationSpy, queryResults, resetConvexMock } from "./convex-mock";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("convex/react", async () => (await import("./convex-mock")).convexReactMock);
afterEach(cleanup);

const user = (over: Record<string, unknown> = {}) => ({
  _id: "u2" as Id<"users">,
  email: "dee@example.com",
  firstName: "Dee",
  platformAdmin: false,
  ...over,
});

describe("tenants panel", () => {
  beforeEach(() => {
    resetConvexMock();
    toast.error.mockReset();
    queryResults.set("platform:listTenants", [
      { _id: "t1" as Id<"tenants">, slug: "elm", name: "Elm Street", publicCatalog: false, activeMembers: 4, adminFirstNames: ["Ann"] },
      { _id: "t2" as Id<"tenants">, slug: "oak", name: "Oak Lane", publicCatalog: true, activeMembers: 0, adminFirstNames: [] },
    ]);
    queryResults.set("platform:searchUsers", [user()]);
  });

  it("lists neighbourhoods with admins and oversight links", () => {
    render(<TenantsPanel />);
    expect(screen.getByText(/admins: Ann/)).toBeInTheDocument();
    expect(screen.getByText(/admins: none/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Oak Lane" })).toHaveAttribute("href", "/n/oak/dashboard");
  });

  it("creates a neighbourhood with validated input", async () => {
    render(<TenantsPanel />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Pine Close" } });
    fireEvent.change(screen.getByLabelText("Slug"), { target: { value: "Bad Slug!" } });
    fireEvent.click(screen.getByRole("button", { name: "Create neighbourhood" }));
    expect(toast.error).toHaveBeenCalled();
    expect(mutationSpy("tenants:create")).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Slug"), { target: { value: "pine-close" } });
    fireEvent.click(screen.getByRole("button", { name: "Create neighbourhood" }));
    await waitFor(() =>
      expect(mutationSpy("tenants:create")).toHaveBeenCalledWith({ name: "Pine Close", slug: "pine-close", publicCatalog: false }),
    );
  });

  it("assigns the first admin of a neighbourhood via user search", async () => {
    render(<TenantsPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Assign admin for Oak Lane" }));
    fireEvent.change(screen.getByLabelText("Find a user for Oak Lane"), { target: { value: "dee" } });
    fireEvent.click(screen.getByRole("button", { name: "Make Dee admin" }));
    fireEvent.click(screen.getByRole("button", { name: "Assign admin" }));
    await waitFor(() =>
      expect(mutationSpy("platform:assignTenantAdmin")).toHaveBeenCalledWith({ tenantId: "t2", userId: "u2" }),
    );
  });
});

describe("platform admins panel", () => {
  beforeEach(() => resetConvexMock());

  it("does not search until two characters are typed", () => {
    queryResults.set("platform:searchUsers", [user()]);
    render(<PlatformAdminsPanel />);
    fireEvent.change(screen.getByLabelText("Find a user"), { target: { value: "d" } });
    expect(screen.queryByText("Dee")).not.toBeInTheDocument();
  });

  it("grants platform admin after confirmation", async () => {
    queryResults.set("platform:searchUsers", [user()]);
    render(<PlatformAdminsPanel />);
    fireEvent.change(screen.getByLabelText("Find a user"), { target: { value: "dee" } });
    expect(screen.getByText("dee@example.com")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Grant platform admin to Dee" }));
    fireEvent.click(screen.getByRole("button", { name: "Grant" }));
    await waitFor(() =>
      expect(mutationSpy("platform:setPlatformAdmin")).toHaveBeenCalledWith({ userId: "u2", value: true }),
    );
  });

  it("revokes platform admin after confirmation", async () => {
    queryResults.set("platform:searchUsers", [user({ platformAdmin: true })]);
    render(<PlatformAdminsPanel />);
    fireEvent.change(screen.getByLabelText("Find a user"), { target: { value: "dee" } });
    fireEvent.click(screen.getByRole("button", { name: "Revoke platform admin from Dee" }));
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    await waitFor(() =>
      expect(mutationSpy("platform:setPlatformAdmin")).toHaveBeenCalledWith({ userId: "u2", value: false }),
    );
  });
});
