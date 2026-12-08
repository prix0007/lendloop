/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { makeT } from "../harness";
import { enqueueLoanEvent } from "../../../convex/model/loanEvents";
import type { LoanEventType } from "../../../convex/lib/validators";

async function seed(t: ReturnType<typeof makeT>) {
  return t.run(async (ctx) => {
    const now = Date.now();
    const mk = (n: string) =>
      ctx.db.insert("users", { clerkId: `c_${n}`, email: `${n}@example.com`, firstName: n, platformAdmin: false, createdAt: now });
    const owner = await mk("Olive");
    const borrower = await mk("Barry");
    const tenantId = await ctx.db.insert("tenants", { slug: "elm", name: "Elm Street", publicCatalog: false, createdAt: now });
    const toolId = await ctx.db.insert("tools", {
      tenantId,
      ownerId: owner,
      name: "Drill",
      category: "power_tools",
      condition: "good",
      description: "SECRET DESCRIPTION",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    const loanId = await ctx.db.insert("loans", {
      tenantId,
      toolId,
      ownerId: owner,
      borrowerId: borrower,
      startDate: "2030-01-01",
      endDate: "2030-01-05",
      status: "pending",
      createdAt: now,
    });
    return { owner, borrower, tenantId, loanId };
  });
}

const ALLOWED = ["eventId", "type", "occurredAt", "loan", "tool", "neighbourhood", "recipient", "actor"].sort();

describe("enqueueLoanEvent", () => {
  const cases: Array<[LoanEventType, "owner" | "borrower", "owner" | "borrower"]> = [
    ["loan.requested", "owner", "borrower"],
    ["loan.cancelled", "owner", "borrower"],
    ["loan.approved", "borrower", "owner"],
    ["loan.declined", "borrower", "owner"],
    ["loan.returned", "borrower", "owner"],
  ];
  for (const [type, recip, actor] of cases) {
    it(`${type} goes to the ${recip} with exactly the allow-listed payload`, async () => {
      const t = makeT();
      const s = await seed(t);
      const names = { owner: "Olive", borrower: "Barry" };
      const outboxId = await t.run(async (ctx) => {
        const loan = (await ctx.db.get(s.loanId))!;
        return enqueueLoanEvent(ctx, { loan, type, actorId: s[actor] });
      });
      const { row, auto, audit } = await t.run(async (ctx) => {
        const row = (await ctx.db.get(outboxId))!;
        const auto = await ctx.db
          .query("automationEvents")
          .withIndex("by_key", (q) => q.eq("idempotencyKey", `delivery:${row.eventId}`))
          .collect();
        const audit = await ctx.db.query("auditLog").collect();
        return { row, auto, audit };
      });
      const p = row.payload;
      expect(Object.keys(p).sort()).toEqual(ALLOWED);
      expect(Object.keys(p.loan).sort()).toEqual(["endDate", "id", "startDate"]);
      expect(Object.keys(p.tool)).toEqual(["name"]);
      expect(Object.keys(p.neighbourhood)).toEqual(["name"]);
      expect(Object.keys(p.recipient).sort()).toEqual(["email", "firstName"]);
      expect(Object.keys(p.actor)).toEqual(["firstName"]);
      expect(JSON.stringify(p)).not.toContain("SECRET");
      expect(p.recipient).toEqual({ email: `${names[recip]}@example.com`, firstName: names[recip] });
      expect(p.actor).toEqual({ firstName: names[actor] });
      expect(p.tool.name).toBe("Drill");
      expect(p.neighbourhood.name).toBe("Elm Street");
      expect(p.eventId).toBe(row.eventId);
      expect(p.eventId).toMatch(/^[0-9a-f-]{36}$/);
      expect(new Date(p.occurredAt).toISOString()).toBe(p.occurredAt);
      expect(row).toMatchObject({ status: "pending", attempts: 0, type, loanId: s.loanId, tenantId: s.tenantId });
      expect(auto).toHaveLength(1);
      expect(auto[0]).toMatchObject({ kind: "delivery", status: "pending", loanId: s.loanId });
      expect(JSON.stringify(audit)).not.toContain("example.com");
    });
  }

  it("creates a distinct event id per call and schedules delivery each time", async () => {
    const t = makeT();
    const s = await seed(t);
    const out = await t.run(async (ctx) => {
      const loan = (await ctx.db.get(s.loanId))!;
      const a = await enqueueLoanEvent(ctx, { loan, type: "loan.requested", actorId: s.borrower });
      const b = await enqueueLoanEvent(ctx, { loan, type: "loan.cancelled", actorId: s.borrower });
      const scheduled = await ctx.db.system.query("_scheduled_functions").collect();
      return { n: scheduled.length, ea: (await ctx.db.get(a))!.eventId, eb: (await ctx.db.get(b))!.eventId };
    });
    expect(out.ea).not.toBe(out.eb);
    expect(out.n).toBe(2);
  });
});
