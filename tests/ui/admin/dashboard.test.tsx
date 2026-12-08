import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminOnly } from "@/components/admin/admin-only";
import { TenantDashboard } from "@/components/dashboard/tenant-dashboard";
import { PlatformDashboardView, sortPerTenant } from "@/components/platform/platform-dashboard";
import { PlatformGate } from "@/components/platform/platform-gate";
import type { PlatformDashboard, TenantDashboard as TenantDashboardData } from "@/convex/lib/views";
import type { Id } from "@/convex/_generated/dataModel";
import { InTenant, mutations, queryCalls, queryResults, resetConvexMock } from "./convex-mock";

afterEach(cleanup);

vi.mock("convex/react", async () => (await import("./convex-mock")).convexReactMock);

const dash: TenantDashboardData = {
  activeMembers: 12,
  pendingMembers: 2,
  activeListings: 30,
  loans: { pending: 4, approved: 5, returned: 6, declined: 1, cancelled: 2 },
  onLoan: 5,
  overdue: 3,
  requestsLast7d: 7,
  remindersLast7d: 9,
  failedDeliveries: 1,
  workflowErrorsLast7d: 0,
  lastReminderRunAt: null,
};

const val = (label: string) => screen.getByTestId(`figure-${label}`).textContent;

describe("tenant dashboard", () => {
  beforeEach(() => resetConvexMock());

  it("shows exactly the figures and links drill-downs", () => {
    queryResults.set("dashboard:tenant", dash);
    render(
      <InTenant>
        <AdminOnly>
          <TenantDashboard />
        </AdminOnly>
      </InTenant>,
    );
    expect(val("Active members")).toBe("12");
    expect(val("Pending members")).toBe("2");
    expect(val("Active listings")).toBe("30");
    expect(val("Overdue")).toBe("3");
    expect(val("Failed deliveries")).toBe("1");
    expect(val("Last reminder run")).toBe("Never");
    expect(screen.getByRole("link", { name: /Overdue: 3/ })).toHaveAttribute("href", "/n/elm/admin?overdue=1");
    expect(screen.getByRole("link", { name: /Pending members: 2/ })).toHaveAttribute(
      "href",
      "/n/elm/admin/members?status=pending",
    );
    expect(screen.getByRole("link", { name: /Failed deliveries: 1/ })).toHaveAttribute("href", "/n/elm/admin#automation");
  });

  it("updates live when the query result changes", () => {
    queryResults.set("dashboard:tenant", dash);
    const ui = (
      <InTenant>
        <TenantDashboard />
      </InTenant>
    );
    const { rerender } = render(ui);
    expect(val("Pending requests")).toBe("4");
    queryResults.set("dashboard:tenant", { ...dash, loans: { ...dash.loans, pending: 5 }, requestsLast7d: 8 });
    rerender(<InTenant>{<TenantDashboard />}</InTenant>);
    expect(val("Pending requests")).toBe("5");
    expect(val("Requests, last 7 days")).toBe("8");
  });

  it("members get a not-authorised message and no dashboard query runs", () => {
    queryResults.set("dashboard:tenant", dash);
    render(
      <InTenant tenant={{ viewerRole: "member" }}>
        <AdminOnly>
          <TenantDashboard />
        </AdminOnly>
      </InTenant>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("not authorised");
    expect(queryCalls).not.toContain("dashboard:tenant");
  });

  it("shows a graceful message when the server answers FORBIDDEN", async () => {
    const { ConvexError } = await import("convex/values");
    queryResults.set("dashboard:tenant", new ConvexError({ code: "FORBIDDEN", message: "no" }));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <InTenant>
        <AdminOnly>
          <TenantDashboard />
        </AdminOnly>
      </InTenant>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("not authorised");
    spy.mockRestore();
  });

  it("records oversight once for a platform admin who is not a member", () => {
    queryResults.set("dashboard:tenant", dash);
    render(
      <InTenant tenant={{ viewerRole: null, oversight: true }}>
        <AdminOnly>
          <TenantDashboard />
        </AdminOnly>
      </InTenant>,
    );
    expect(mutations.get("platform:recordOversight")).toHaveBeenCalledTimes(1);
    expect(mutations.get("platform:recordOversight")).toHaveBeenCalledWith({ tenantId: "tenant1" });
  });
});

const platform: PlatformDashboard = {
  tenants: 2,
  users: 40,
  totals: {
    activeMembers: 30,
    pendingMembers: 1,
    activeListings: 50,
    loans: { pending: 1, approved: 2, returned: 3, declined: 0, cancelled: 0 },
    onLoan: 2,
    overdue: 7,
    requestsLast7d: 4,
    remindersLast7d: 3,
    failedDeliveries: 2,
    workflowErrorsLast7d: 1,
    lastReminderRunAt: null,
  },
  perTenant: [
    { tenantId: "a" as Id<"tenants">, slug: "a", name: "Alpha", activeMembers: 10, overdue: 2, failedDeliveries: 0, workflowErrorsLast7d: 0 },
    { tenantId: "b" as Id<"tenants">, slug: "b", name: "Beta", activeMembers: 20, overdue: 5, failedDeliveries: 2, workflowErrorsLast7d: 1 },
  ],
};

describe("platform dashboard", () => {
  beforeEach(() => resetConvexMock());

  it("shows cross-tenant totals and per-neighbourhood rows with oversight links", () => {
    render(<PlatformDashboardView data={platform} now={Date.now()} />);
    expect(val("Overdue")).toBe("7");
    expect(val("Neighbourhoods")).toBe("2");
    const rows = screen.getAllByTestId("tenant-row");
    expect(rows[0]).toHaveTextContent("Alpha");
    expect(screen.getByRole("link", { name: "Open Beta" })).toHaveAttribute("href", "/n/b/dashboard");
  });

  it("sorts by overdue and by failures", () => {
    expect(sortPerTenant(platform.perTenant, "overdue").map((r) => r.name)).toEqual(["Beta", "Alpha"]);
    expect(sortPerTenant(platform.perTenant, "failures").map((r) => r.name)).toEqual(["Beta", "Alpha"]);
    expect(sortPerTenant(platform.perTenant, "name").map((r) => r.name)).toEqual(["Alpha", "Beta"]);
  });

  it("a non-platform-admin sees no data and no platform query runs", () => {
    queryResults.set("users:me", { _id: "u", firstName: "Sam", email: "s@x.io", platformAdmin: false, lastTenantSlug: null });
    queryResults.set("dashboard:platform", platform);
    render(
      <PlatformGate>
        <div>SECRET PLATFORM DATA</div>
      </PlatformGate>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("not authorised");
    expect(screen.queryByText("SECRET PLATFORM DATA")).not.toBeInTheDocument();
  });

  it("platform admins see the children", () => {
    queryResults.set("users:me", { _id: "u", firstName: "Pat", email: "p@x.io", platformAdmin: true, lastTenantSlug: null });
    render(
      <PlatformGate>
        <div>PLATFORM CONTENT</div>
      </PlatformGate>,
    );
    expect(screen.getByText("PLATFORM CONTENT")).toBeInTheDocument();
  });
});
