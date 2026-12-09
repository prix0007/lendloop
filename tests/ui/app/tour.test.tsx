/** Spec onboarding-tour (UI). convex/react is mocked with the shared admin mock. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildTourSteps, TourOverlay, TourProvider, useTour } from "@/components/onboarding/tour";
import { mutationSpy, queryCalls, queryResults, resetConvexMock } from "../admin/convex-mock";

vi.mock("convex/react", async () => (await import("../admin/convex-mock")).convexReactMock);

afterEach(cleanup);

/** Anchors the tour highlights, as the real shell renders them. */
function Anchors({ admin = false }: { admin?: boolean }) {
  return (
    <div>
      {["nav-tools", "nav-my-listings", "nav-my-requests", "nav-chat", "switcher", "help"].map((id) => (
        <span key={id} data-tour={id}>
          {id}
        </span>
      ))}
      {admin ? <span data-tour="nav-admin">admin</span> : null}
    </div>
  );
}

function ReplayButton() {
  const tour = useTour();
  return (
    <button type="button" onClick={tour.start}>
      replay
    </button>
  );
}

const me = (tourCompleted: boolean) => ({
  _id: "u1",
  firstName: "Lee",
  email: "lee@example.test",
  platformAdmin: false,
  lastTenantSlug: "maple",
  tourCompleted,
});

describe("buildTourSteps", () => {
  it("adds the admin step only for neighbourhood admins and greets by first name", () => {
    const member = buildTourSteps({ tenantName: "Maple Court", firstName: "Lee", isAdmin: false });
    const admin = buildTourSteps({ tenantName: "Maple Court", firstName: "Lee", isAdmin: true });
    expect(member.map((s) => s.id)).not.toContain("admin");
    expect(admin.map((s) => s.id)).toContain("admin");
    expect(member[0].title).toBe("Welcome to Maple Court, Lee!");
    expect(member.map((s) => s.id)).toEqual(["welcome", "tools", "listings", "requests", "chat", "switcher", "help"]);
  });
});

describe("TourProvider", () => {
  beforeEach(() => resetConvexMock());

  it("starts automatically for a member who has not completed it, and Skip records completion", () => {
    queryResults.set("users:me", me(false));
    render(
      <TourProvider tenantName="Maple Court" isAdmin={false} oversight={false}>
        <Anchors />
      </TourProvider>,
    );
    const dialog = screen.getByRole("dialog", { name: "Welcome to Maple Court, Lee!" });
    expect(dialog).toHaveTextContent("Step 1 of 7");
    expect(dialog).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Skip tour" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mutationSpy("users:completeTour")).toHaveBeenCalledWith({});
  });

  it("does not start for a member who already completed it, but can be replayed without re-recording", () => {
    queryResults.set("users:me", me(true));
    render(
      <TourProvider tenantName="Maple Court" isAdmin={false} oversight={false}>
        <Anchors />
        <ReplayButton />
      </TourProvider>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "replay" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Step 1 of 7");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mutationSpy("users:completeTour")).not.toHaveBeenCalled();
  });

  it("never starts (and runs no me query) for a platform admin in oversight", () => {
    queryResults.set("users:me", me(false));
    render(
      <TourProvider tenantName="Maple Court" isAdmin oversight>
        <Anchors admin />
      </TourProvider>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(queryCalls).not.toContain("users:me");
  });
});

describe("TourOverlay", () => {
  it("walks Next/Back to Done, counts only steps whose anchor exists, and closes on Done", () => {
    const onClose = vi.fn();
    const steps = buildTourSteps({ tenantName: "Maple Court", isAdmin: true });
    // No nav-admin anchor on the page: the admin step is dropped (7 of 8 remain).
    // Anchors are on the page before the tour mounts (as with the real shell).
    render(<Anchors />);
    render(<TourOverlay steps={steps} onClose={onClose} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("Step 1 of 7");
    fireEvent.click(screen.getByRole("button", { name: "Show me around" }));
    expect(screen.getByRole("dialog", { name: "Browse tools" })).toHaveTextContent("Step 2 of 7");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Step 1 of 7");
    for (let i = 0; i < 6; i++) fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowRight" });
    expect(screen.getByRole("dialog", { name: "Need a refresher?" })).toHaveTextContent("Step 7 of 7");
    expect(screen.queryByRole("button", { name: "Skip tour" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(<Anchors />);
    render(<TourOverlay steps={buildTourSteps({ tenantName: "X", isAdmin: false })} onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
