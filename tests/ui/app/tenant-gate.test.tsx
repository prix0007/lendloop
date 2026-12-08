import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TenantGate } from "@/components/app/tenant-gate";
import { mutations, queryCalls, queryResults, resetConvexMock, tenantFixture } from "../admin/convex-mock";

afterEach(cleanup);

vi.mock("convex/react", async () => (await import("../admin/convex-mock")).convexReactMock);
// Shell pieces are irrelevant here (they pull in next/navigation and their own queries).
vi.mock("@/components/app/app-shell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/tenancy/neighbourhood-switcher", () => ({ NeighbourhoodSwitcher: () => null }));
vi.mock("@/components/chat/unread-badge", () => ({ UnreadBadge: () => null }));

describe("TenantGate oversight recording (CC7.2)", () => {
  beforeEach(() => resetConvexMock());

  it("calls recordOversight once and only then mounts the page when bySlug says oversight", async () => {
    queryResults.set("tenants:bySlug", tenantFixture({ viewerRole: null, oversight: true }));
    render(
      <TenantGate slug="elm">
        <p>chat page</p>
      </TenantGate>,
    );
    await waitFor(() => expect(screen.getByText("chat page")).toBeInTheDocument());
    expect(mutations.get("platform:recordOversight")).toHaveBeenCalledTimes(1);
    expect(mutations.get("platform:recordOversight")).toHaveBeenCalledWith({ tenantId: "tenant1" });
  });

  it("does not render children (so none of their queries run) before recording has resolved", () => {
    queryResults.set("tenants:bySlug", tenantFixture({ viewerRole: null, oversight: true }));
    // Never resolves: the grant is not there yet.
    mutations.set("platform:recordOversight", vi.fn().mockReturnValue(new Promise(() => {})));
    render(
      <TenantGate slug="elm">
        <p>chat page</p>
      </TenantGate>,
    );
    expect(screen.queryByText("chat page")).toBeNull();
    expect(queryCalls.filter((c) => c !== "tenants:bySlug")).toEqual([]);
  });

  it("does not record anything for an ordinary member", async () => {
    queryResults.set("tenants:bySlug", tenantFixture({ viewerRole: "member", oversight: false }));
    render(
      <TenantGate slug="elm">
        <p>chat page</p>
      </TenantGate>,
    );
    expect(screen.getByText("chat page")).toBeInTheDocument();
    expect(mutations.get("platform:recordOversight")).toBeUndefined();
  });
});
