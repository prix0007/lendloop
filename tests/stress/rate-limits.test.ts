/// <reference types="vite/client" />
/** Stress (4): rate limits saturate exactly and per user. SOC 2 CC6.1/A1.2 (abuse resistance). */
import { describe, expect, it } from "vitest";
import { makeT, seedRun } from "../convex/harness";
import { api } from "../../convex/_generated/api";
import { ensureChannel } from "../../convex/lib/helpers";
import { addDays, todayUtc } from "../../convex/lib/dates";
import { as, codeOf, record, seedPeople, seedTenantRow, seedToolRow, timed } from "./util";

const start = addDays(todayUtc(), 2);
const end = addDays(todayUtc(), 4);

describe("rate limits", () => {
  it("(4a) loans.request: 10 succeed, the 11th within the hour is RATE_LIMITED; another user is unaffected", async ({ task }) => {
    const t = makeT();
    const tenantId = await seedTenantRow(t, "rl-loans");
    const [owner] = await seedPeople(t, tenantId, 1, "owner");
    const [b1, b2] = await seedPeople(t, tenantId, 2, "borrower");
    const tools = await Promise.all(Array.from({ length: 13 }, (_, i) => seedToolRow(t, tenantId, owner.id, `Tool ${i}`)));

    const codes: string[] = [];
    const { ms } = await timed(async () => {
      for (let i = 0; i < 12; i++) {
        codes.push(await codeOf(() => as(t, b1).mutation(api.loans.request, { tenantId, toolId: tools[i], startDate: start, endDate: end })));
      }
    });
    expect(codes.slice(0, 10)).toEqual(Array(10).fill("OK"));
    expect(codes[10]).toBe("RATE_LIMITED");
    expect(codes[11]).toBe("RATE_LIMITED");
    // Another borrower is not affected by b1's exhaustion.
    expect(await codeOf(() => as(t, b2).mutation(api.loans.request, { tenantId, toolId: tools[12], startDate: start, endDate: end }))).toBe("OK");
    const loansOfB1 = await t.run(async (ctx) => (await ctx.db.query("loans").withIndex("by_tenant_borrower", (q) => q.eq("tenantId", tenantId).eq("borrowerId", b1.id)).collect()).length);
    expect(loansOfB1).toBe(10);
    record(task, "loans.request limit", { calls: 12, ok: 10, rateLimited: 2, totalMs: ms });
  });

  it("(4b) chat.send: 30 succeed, the 31st within a minute is RATE_LIMITED; another user is unaffected", async ({ task }) => {
    const t = makeT();
    const tenantId = await seedTenantRow(t, "rl-chat");
    const [u1, u2] = await seedPeople(t, tenantId, 2, "chatter");
    const channelId = await seedRun(t, (ctx) => ensureChannel(ctx, tenantId));
    const codes: string[] = [];
    const { ms } = await timed(async () => {
      for (let i = 0; i < 32; i++) {
        codes.push(await codeOf(() => as(t, u1).mutation(api.chat.send, { tenantId, conversationId: channelId, body: `hello ${i}` })));
      }
    });
    expect(codes.slice(0, 30)).toEqual(Array(30).fill("OK"));
    expect(codes[30]).toBe("RATE_LIMITED");
    expect(codes[31]).toBe("RATE_LIMITED");
    expect(await codeOf(() => as(t, u2).mutation(api.chat.send, { tenantId, conversationId: channelId, body: "hi" }))).toBe("OK");
    const stored = await t.run(async (ctx) => (await ctx.db.query("messages").collect()).length);
    expect(stored).toBe(31);
    record(task, "chat.send limit", { calls: 32, ok: 30, rateLimited: 2, totalMs: ms });
  });

  it("(4c) invites.redeem: 10 valid redemptions succeed, the 11th within the hour is RATE_LIMITED; others unaffected", async ({ task }) => {
    const t = makeT();
    const tenantId = await seedTenantRow(t, "rl-invite");
    const [admin] = await seedPeople(t, tenantId, 1, "admin", { admin: true });
    const [u1, u2] = await seedPeople(t, tenantId, 2, "joiner");
    const { token } = await as(t, admin).mutation(api.invites.create, { tenantId, ttlDays: 1, requiresApproval: false });
    const codes: string[] = [];
    for (let i = 0; i < 12; i++) codes.push(await codeOf(() => as(t, u1).mutation(api.invites.redeem, { token })));
    expect(codes.slice(0, 10)).toEqual(Array(10).fill("OK"));
    expect(codes[10]).toBe("RATE_LIMITED");
    expect(codes[11]).toBe("RATE_LIMITED");
    expect(await codeOf(() => as(t, u2).mutation(api.invites.redeem, { token }))).toBe("OK");
    record(task, "invites.redeem limit (valid token)", { calls: 12, ok: 10, rateLimited: 2 });
  });

  /**
   * DEFECT (found by this suite): the rate-limit counter is written inside the same mutation transaction that
   * then throws NOT_FOUND for an invalid token. A thrown Convex mutation rolls back ALL its writes, including the
   * rate limiter's component state, so failed guesses are never counted and invite-token guessing is unthrottled.
   * Expected per D10: the 11th attempt (valid or not) within the hour is RATE_LIMITED. Marked it.fails until fixed.
   */
  // Was a defect (thrown NOT_FOUND rolled back the limiter); fixed in Wave 3: invalid tokens now
  // return { status: "invalid" } without throwing, so every guess consumes the inviteRedeem budget.
  it("(4d) invalid-token redemption attempts are rate limited (11th attempt -> RATE_LIMITED)", async () => {
    const t = makeT();
    const tenantId = await seedTenantRow(t, "rl-invite-bad");
    const [u1] = await seedPeople(t, tenantId, 1, "guesser");
    const statuses: string[] = [];
    for (let i = 0; i < 12; i++) {
      try {
        const r = await as(t, u1).mutation(api.invites.redeem, { token: `guess-${i}` });
        statuses.push(r.status);
      } catch (e) {
        statuses.push(await codeOf(() => Promise.reject(e)));
      }
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill("invalid"));
    expect(statuses.slice(10)).toEqual(["RATE_LIMITED", "RATE_LIMITED"]);
  });

  /** Same rollback class for loans: validation/conflict errors after the limiter call do not consume budget. Informational. */
  it("(4e) loans.request: a request rejected after the limiter check (duplicate pending) does not consume budget", async ({ task }) => {
    const t = makeT();
    const tenantId = await seedTenantRow(t, "rl-rollback");
    const [owner] = await seedPeople(t, tenantId, 1, "owner");
    const [b] = await seedPeople(t, tenantId, 1, "borrower");
    const tool = await seedToolRow(t, tenantId, owner.id);
    expect(await codeOf(() => as(t, b).mutation(api.loans.request, { tenantId, toolId: tool, startDate: start, endDate: end }))).toBe("OK");
    const codes: string[] = [];
    for (let i = 0; i < 30; i++) codes.push(await codeOf(() => as(t, b).mutation(api.loans.request, { tenantId, toolId: tool, startDate: start, endDate: end })));
    const rl = codes.filter((c) => c === "RATE_LIMITED").length;
    record(task, "loans.request duplicate-pending spam (30 rejected calls)", { conflict: codes.filter((c) => c === "CONFLICT").length, rateLimited: rl });
    // Rejected calls roll back the limiter write, so they are CONFLICT, never RATE_LIMITED.
    expect(codes.every((c) => c === "CONFLICT")).toBe(true);
  });
});
