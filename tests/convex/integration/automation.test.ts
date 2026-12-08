/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeT, type T } from "../harness";
import { internal } from "../../../convex/_generated/api";
import { seedTenant } from "./fixtures";
import type { Id } from "../../../convex/_generated/dataModel";

const events = (t: T) => t.run((ctx) => ctx.db.query("automationEvents").take(100));
const kindEvents = async (t: T, kind: string) => (await events(t)).filter((e) => e.kind === kind);

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

const reminder = (loanId: Id<"loans">, status: "sent" | "failed", date = "2030-02-01") => ({
  idempotencyKey: `reminder:${loanId}:${date}`,
  loanId,
  kind: "reminder" as const,
  status,
  channel: "mock" as const,
});

describe("automation.recordEvent", () => {
  it("creates a record on a new key, with the tenant resolved from the loan", async () => {
    const t = makeT();
    const s = await seedTenant(t, { status: "approved" });
    const r = await t.mutation(internal.automation.recordEvent, { body: reminder(s.loanId, "sent") });
    expect(r).toEqual({ result: "created" });
    const rows = await kindEvents(t, "reminder");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenantId: s.tenantId, loanId: s.loanId, status: "sent", channel: "mock" });
  });

  it("answers duplicate and changes nothing on a repeated key", async () => {
    const t = makeT();
    const s = await seedTenant(t, { status: "approved" });
    await t.mutation(internal.automation.recordEvent, { body: reminder(s.loanId, "sent") });
    const before = await kindEvents(t, "reminder");
    vi.setSystemTime(Date.now() + 60_000);
    const r = await t.mutation(internal.automation.recordEvent, { body: { ...reminder(s.loanId, "failed"), detail: "later" } });
    expect(r).toEqual({ result: "duplicate" });
    expect(await kindEvents(t, "reminder")).toEqual(before);
  });

  it("upgrades failed to sent without creating a second record, but never downgrades", async () => {
    const t = makeT();
    const s = await seedTenant(t, { status: "approved" });
    await t.mutation(internal.automation.recordEvent, { body: { ...reminder(s.loanId, "failed"), detail: "smtp down" } });
    const r = await t.mutation(internal.automation.recordEvent, { body: reminder(s.loanId, "sent") });
    expect(r).toEqual({ result: "duplicate" });
    let rows = await kindEvents(t, "reminder");
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("sent");
    await t.mutation(internal.automation.recordEvent, { body: reminder(s.loanId, "failed") });
    rows = await kindEvents(t, "reminder");
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("sent");
  });

  it("records notification outcomes once per notify:<eventId>", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    const body = { idempotencyKey: "notify:evt-1", loanId: s.loanId, kind: "notification" as const, status: "sent" as const, channel: "email" as const };
    expect(await t.mutation(internal.automation.recordEvent, { body })).toEqual({ result: "created" });
    expect(await t.mutation(internal.automation.recordEvent, { body })).toEqual({ result: "duplicate" });
    expect(await kindEvents(t, "notification")).toHaveLength(1);
  });

  it("redacts emails and truncates detail to 500 characters", async () => {
    const t = makeT();
    const s = await seedTenant(t, { status: "approved" });
    await t.mutation(internal.automation.recordEvent, {
      body: { ...reminder(s.loanId, "failed"), detail: `rejected sam@example.com ${"y".repeat(800)}` },
    });
    const [row] = await kindEvents(t, "reminder");
    expect(row.detail).not.toContain("sam@example.com");
    expect(row.detail!.length).toBeLessThanOrEqual(500);
  });

  it("throws NOT_FOUND for an unknown or malformed loan id and INVALID_INPUT for a bad key", async () => {
    const t = makeT();
    const s = await seedTenant(t, { status: "approved" });
    const ghost = await t.run(async (ctx) => {
      await ctx.db.delete(s.loanId);
      return s.loanId;
    });
    await expect(t.mutation(internal.automation.recordEvent, { body: reminder(ghost, "sent") })).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    await expect(
      t.mutation(internal.automation.recordEvent, { body: { ...reminder(ghost, "sent"), loanId: "not-an-id" } }),
    ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    const s2 = await seedTenant(t, { slug: "oak", status: "approved" });
    await expect(
      t.mutation(internal.automation.recordEvent, { body: { ...reminder(s2.loanId, "sent"), idempotencyKey: "reminder:other:2030-02-01" } }),
    ).rejects.toMatchObject({ data: { code: "INVALID_INPUT" } });
    await expect(
      t.mutation(internal.automation.recordEvent, { body: { ...reminder(s2.loanId, "sent"), idempotencyKey: `reminder:${s2.loanId}:tomorrow` } }),
    ).rejects.toMatchObject({ data: { code: "INVALID_INPUT" } });
    expect(await events(t)).toHaveLength(0);
  });
});

describe("automation.recordWorkflowError", () => {
  const err = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: "n8n-error:42",
    workflowName: "Overdue reminders",
    executionId: "42",
    lastNodeExecuted: "Send email",
    message: "SMTP rejected",
    ...over,
  });

  it("stores one record per execution (created, then duplicate)", async () => {
    const t = makeT();
    expect(await t.mutation(internal.automation.recordWorkflowError, { body: err() })).toEqual({ result: "created" });
    expect(await t.mutation(internal.automation.recordWorkflowError, { body: err({ message: "again" }) })).toEqual({ result: "duplicate" });
    const rows = await kindEvents(t, "workflow_error");
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("failed");
    expect(rows[0].tenantId).toBeUndefined();
  });

  it("redacts emails and truncates to 500 characters", async () => {
    const t = makeT();
    await t.mutation(internal.automation.recordWorkflowError, {
      body: err({ message: `failed for sam@example.com: ${"z".repeat(900)}` }),
    });
    const [row] = await kindEvents(t, "workflow_error");
    expect(row.detail).not.toContain("sam@example.com");
    expect(row.detail!.length).toBeLessThanOrEqual(500);
  });

  it("resolves the tenant from the loan id; an unknown loan id leaves it tenant-less", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    await t.mutation(internal.automation.recordWorkflowError, { body: err({ loanId: s.loanId }) });
    await t.mutation(internal.automation.recordWorkflowError, {
      body: err({ idempotencyKey: "n8n-error:43", executionId: "43", loanId: "garbage" }),
    });
    const rows = await kindEvents(t, "workflow_error");
    expect(rows.find((r) => r.idempotencyKey === "n8n-error:42")!.tenantId).toBe(s.tenantId);
    expect(rows.find((r) => r.idempotencyKey === "n8n-error:43")!.tenantId).toBeUndefined();
  });

  it("rejects a key that does not match the execution id", async () => {
    const t = makeT();
    await expect(
      t.mutation(internal.automation.recordWorkflowError, { body: err({ idempotencyKey: "n8n-error:99" }) }),
    ).rejects.toMatchObject({ data: { code: "INVALID_INPUT" } });
  });
});

describe("automation.listOverdue", () => {
  const today = "2030-02-10";
  it("lists approved unreturned loans that ended before today with days overdue", async () => {
    const t = makeT();
    const s = await seedTenant(t, { status: "approved", endDate: "2030-02-07" });
    const loans = (await t.query(internal.automation.listOverdue, { today })).loans;
    expect(loans).toHaveLength(1);
    expect(loans[0]).toMatchObject({
      loanId: s.loanId,
      toolName: "Drill",
      neighbourhoodName: "Elm Street",
      endDate: "2030-02-07",
      daysOverdue: 3,
      borrower: { email: "Barry-elm@example.com", firstName: "Barry" },
    });
  });

  it("excludes returned loans, loans ending today and pending loans", async () => {
    const t = makeT();
    await seedTenant(t, { slug: "a", status: "returned", endDate: "2030-02-03" });
    await seedTenant(t, { slug: "b", status: "approved", endDate: today });
    await seedTenant(t, { slug: "c", status: "pending", endDate: "2030-02-01" });
    expect((await t.query(internal.automation.listOverdue, { today })).loans).toHaveLength(0);
  });

  it("stops listing a loan once the owner or the borrower is no longer an active member", async () => {
    for (const who of ["owner", "borrower"] as const) {
      const t = makeT();
      const s = await seedTenant(t, { status: "approved", endDate: "2030-02-07" });
      expect((await t.query(internal.automation.listOverdue, { today })).loans).toHaveLength(1);
      await t.run(async (ctx) => {
        const m = await ctx.db
          .query("memberships")
          .withIndex("by_tenant_user", (q) => q.eq("tenantId", s.tenantId).eq("userId", s[who]))
          .unique();
        await ctx.db.patch(m!._id, { status: "removed" });
      });
      expect((await t.query(internal.automation.listOverdue, { today })).loans, who).toHaveLength(0);
    }
  });

  it("omits a loan with a sent reminder today, keeps it after a failed one, and returns it again tomorrow", async () => {
    const t = makeT();
    const s = await seedTenant(t, { status: "approved", endDate: "2030-02-07" });
    await t.mutation(internal.automation.recordEvent, { body: reminder(s.loanId, "failed", today) });
    expect((await t.query(internal.automation.listOverdue, { today })).loans).toHaveLength(1);
    await t.mutation(internal.automation.recordEvent, { body: reminder(s.loanId, "sent", today) });
    expect((await t.query(internal.automation.listOverdue, { today })).loans).toHaveLength(0);
    const next = (await t.query(internal.automation.listOverdue, { today: "2030-02-11" })).loans;
    expect(next).toHaveLength(1);
    expect(next[0].daysOverdue).toBe(4);
  });

  it("returns at most 200 loans and spans tenants", async () => {
    const t = makeT();
    await seedTenant(t, { slug: "a", status: "approved", endDate: "2030-02-01" });
    await seedTenant(t, { slug: "b", status: "approved", endDate: "2030-02-02" });
    const loans = (await t.query(internal.automation.listOverdue, { today })).loans;
    expect(loans.map((l) => l.neighbourhoodName)).toHaveLength(2);
    expect(loans[0].endDate <= loans[1].endDate).toBe(true);
    await t.run(async (ctx) => {
      const base = (await ctx.db.query("loans").first())!;
      for (let i = 0; i < 205; i++) {
        const { _id, _creationTime, ...rest } = base;
        void _id;
        void _creationTime;
        await ctx.db.insert("loans", rest);
      }
    });
    expect((await t.query(internal.automation.listOverdue, { today })).loans).toHaveLength(200);
  });
});
