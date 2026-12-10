/** loans.incomingPendingCount: nav cue for pending requests on the caller's tools. */
import { describe, expect, it } from "vitest";
import { api } from "../../../convex/_generated/api";
import { makeT } from "../harness";
import { addLoan, as, code, seed } from "./fixtures";

describe("loans.incomingPendingCount", () => {
  it("counts only pending requests on the caller's own tools in this neighbourhood", async () => {
    const t = makeT();
    const s = await seed(t);
    await addLoan(t, s);
    await addLoan(t, s, { borrower: s.other });
    await addLoan(t, s, { status: "approved" });
    await addLoan(t, s, { status: "declined" });
    await addLoan(t, s, { tenantId: s.otherTenantId, toolId: s.foreignToolId });
    expect(await as(t, s.owner).query(api.loans.incomingPendingCount, { tenantId: s.tenantId })).toBe(2);
    // Borrower owns nothing: their own outgoing requests are not "incoming".
    expect(await as(t, s.borrower).query(api.loans.incomingPendingCount, { tenantId: s.tenantId })).toBe(0);
  });

  it("caps the count at 100 so the UI can show 99+", async () => {
    const t = makeT();
    const s = await seed(t);
    for (let i = 0; i < 105; i++) await addLoan(t, s);
    expect(await as(t, s.owner).query(api.loans.incomingPendingCount, { tenantId: s.tenantId })).toBe(100);
  });

  it("rejects anonymous callers and non-members", async () => {
    const t = makeT();
    const s = await seed(t);
    expect(await code(t.query(api.loans.incomingPendingCount, { tenantId: s.tenantId }))).toBe("UNAUTHENTICATED");
    expect(await code(as(t, s.outsider).query(api.loans.incomingPendingCount, { tenantId: s.tenantId }))).not.toBeNull();
  });
});
