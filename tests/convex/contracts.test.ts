/** Wave 0 baseline: frozen pure helpers (lib/dates, lib/hmac canonical string, lib/errors). */
import { describe, expect, it } from "vitest";
import { addDays, daysOverdue, isIsoDate, isOverdue, overlaps, validateLoanRange } from "../../convex/lib/dates";
import { canonicalString } from "../../convex/lib/hmac";
import { appError, readAppError } from "../../convex/lib/errors";

const TODAY = "2026-03-10";

describe("lib/dates", () => {
  it("validates ISO calendar dates", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-2-1")).toBe(false);
  });

  it("accepts a valid range and rejects each rule", () => {
    expect(validateLoanRange(TODAY, addDays(TODAY, 29), TODAY)).toBeNull();
    expect(validateLoanRange(addDays(TODAY, -1), TODAY, TODAY)?.field).toBe("startDate");
    expect(validateLoanRange(TODAY, addDays(TODAY, -1), TODAY)?.field).toBe("endDate");
    expect(validateLoanRange(TODAY, addDays(TODAY, 30), TODAY)?.field).toBe("endDate"); // 31 days inclusive
    expect(validateLoanRange(addDays(TODAY, 91), addDays(TODAY, 92), TODAY)?.field).toBe("startDate");
    expect(validateLoanRange("bad", TODAY, TODAY)?.field).toBe("startDate");
  });

  it("treats ranges as inclusive when checking overlap", () => {
    const a = { startDate: "2026-03-01", endDate: "2026-03-05" };
    expect(overlaps(a, { startDate: "2026-03-05", endDate: "2026-03-07" })).toBe(true);
    expect(overlaps(a, { startDate: "2026-03-06", endDate: "2026-03-07" })).toBe(false);
  });

  it("computes overdue only for approved, unreturned loans past their end date", () => {
    const loan = { status: "approved", startDate: "2026-03-01", endDate: "2026-03-08" };
    expect(isOverdue(loan, TODAY)).toBe(true);
    expect(isOverdue({ ...loan, returnedAt: 1 }, TODAY)).toBe(false);
    expect(isOverdue({ ...loan, status: "pending" }, TODAY)).toBe(false);
    expect(isOverdue({ ...loan, endDate: TODAY }, TODAY)).toBe(false);
    expect(daysOverdue("2026-03-08", TODAY)).toBe(2);
  });
});

describe("lib/hmac canonicalString", () => {
  it("joins ts.METHOD.path.body with an uppercased method", () => {
    expect(canonicalString({ timestamp: 1700000000, method: "post", path: "/n8n/automation-event", body: '{"a":1}' })).toBe(
      '1700000000.POST./n8n/automation-event.{"a":1}',
    );
  });
});

describe("lib/errors", () => {
  it("round-trips the AppError shape", () => {
    expect(readAppError(appError("CONFLICT", "Dates overlap"))).toEqual({ code: "CONFLICT", message: "Dates overlap" });
    expect(readAppError(new Error("boom"))).toBeNull();
  });
});
