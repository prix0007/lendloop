/**
 * CC7.2 / CC6.1: platform-admin oversight is server-enforced. Reading a tenant you are not a member
 * of requires a short-lived grant created by platform.recordOversight (which also writes the audit
 * row); and an oversight viewer never gets participant powers in DMs or loan threads.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../../convex/_generated/api";
import { asUser, makeT } from "../harness";
import { createLoanThread, ensureChannel } from "../../../convex/model/chatThreads";
import { expectCode, join, mkTenant, mkUser, type T, type U } from "./helpers";
import type { Id } from "../../../convex/_generated/dataModel";

afterEach(() => vi.useRealTimers());

const page = { numItems: 10, cursor: null };

async function world() {
  const t = makeT();
  const tenant = await mkTenant(t, "a");
  const admin = await mkUser(t, "admin");
  const member = await mkUser(t, "member");
  const pa = await mkUser(t, "pa", true);
  await join(t, tenant, admin.id, "admin");
  await join(t, tenant, member.id);
  const channelId = await t.run((ctx) => ensureChannel(ctx, tenant));
  return { t, tenant, admin, member, pa, channelId };
}

type W = Awaited<ReturnType<typeof world>>;

/** The four reads named by the audit item, as the platform admin. */
function oversightCalls(w: W) {
  const u = asUser(w.t, w.pa);
  return [
    () => u.query(api.admin.listLoans, { tenantId: w.tenant, paginationOpts: page }),
    () => u.query(api.dashboard.tenant, { tenantId: w.tenant }),
    () => u.query(api.chat.messages, { tenantId: w.tenant, conversationId: w.channelId, paginationOpts: page }),
    () => u.query(api.members.list, { tenantId: w.tenant }),
  ];
}

const accessedRows = (t: T, tenantId: Id<"tenants">) =>
  t.run(async (ctx) =>
    (await ctx.db.query("auditLog").collect()).filter((r) => r.action === "oversight.accessed" && r.tenantId === tenantId),
  );

describe("oversight grant", () => {
  it("a platform admin without a grant is FORBIDDEN on tenant reads", async () => {
    const w = await world();
    for (const call of oversightCalls(w)) await expectCode(call(), "FORBIDDEN");
    expect(await accessedRows(w.t, w.tenant)).toHaveLength(0);
  });

  it("after recordOversight the same calls succeed and exactly one audit row exists", async () => {
    const w = await world();
    await asUser(w.t, w.pa).mutation(api.platform.recordOversight, { tenantId: w.tenant });
    for (const call of oversightCalls(w)) await expect(call()).resolves.toBeDefined();
    const rows = await accessedRows(w.t, w.tenant);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorId: w.pa.id, tenantId: w.tenant });
    // A renewal inside the same session refreshes the grant without a second audit row.
    await asUser(w.t, w.pa).mutation(api.platform.recordOversight, { tenantId: w.tenant });
    expect(await accessedRows(w.t, w.tenant)).toHaveLength(1);
  });

  it("the grant expires after an hour and a new recordOversight audits again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    const w = await world();
    await asUser(w.t, w.pa).mutation(api.platform.recordOversight, { tenantId: w.tenant });
    for (const call of oversightCalls(w)) await expect(call()).resolves.toBeDefined();
    vi.setSystemTime(new Date("2030-01-01T01:00:01Z"));
    for (const call of oversightCalls(w)) await expectCode(call(), "FORBIDDEN");
    await asUser(w.t, w.pa).mutation(api.platform.recordOversight, { tenantId: w.tenant });
    for (const call of oversightCalls(w)) await expect(call()).resolves.toBeDefined();
    expect(await accessedRows(w.t, w.tenant)).toHaveLength(2);
  });

  it("a grant is per tenant", async () => {
    const w = await world();
    const other = await mkTenant(t0(w), "b");
    await asUser(w.t, w.pa).mutation(api.platform.recordOversight, { tenantId: w.tenant });
    await expectCode(asUser(w.t, w.pa).query(api.members.list, { tenantId: other }), "FORBIDDEN");
  });

  it("a platform admin who is an active member needs no grant", async () => {
    const w = await world();
    await join(w.t, w.tenant, w.pa.id, "member");
    for (const call of oversightCalls(w)) await expect(call()).resolves.toBeDefined();
    await asUser(w.t, w.pa).mutation(api.platform.recordOversight, { tenantId: w.tenant });
    expect(await accessedRows(w.t, w.tenant)).toHaveLength(0);
  });

  it("only platform admins can record oversight", async () => {
    const w = await world();
    await expectCode(asUser(w.t, w.member).mutation(api.platform.recordOversight, { tenantId: w.tenant }), "FORBIDDEN");
  });
});

const t0 = (w: W) => w.t;

describe("oversight viewer is never a participant (removed platform-admin membership)", () => {
  async function seeded() {
    const w = await world();
    const x: U = await mkUser(w.t, "x");
    await join(w.t, w.tenant, x.id);
    const pMembership = await join(w.t, w.tenant, w.pa.id, "member");
    const loanId = await w.t.run((ctx) =>
      ctx.db.insert("tools", {
        tenantId: w.tenant,
        ownerId: w.pa.id,
        name: "Drill",
        category: "other",
        condition: "good",
        description: "d",
        isActive: true,
        createdAt: 1,
        updatedAt: 1,
      }),
    );
    const loan = await w.t.run(async (ctx) => {
      const id = await ctx.db.insert("loans", {
        tenantId: w.tenant,
        toolId: loanId,
        ownerId: w.pa.id,
        borrowerId: x.id,
        startDate: "2030-01-01",
        endDate: "2030-01-02",
        status: "pending",
        createdAt: 1,
      });
      return (await ctx.db.get(id))!;
    });
    const threadId = await w.t.run((ctx) => createLoanThread(ctx, loan));
    const dmId = await asUser(w.t, w.pa).mutation(api.chat.openDm, { tenantId: w.tenant, otherUserId: x.id });
    const paMsg = await asUser(w.t, w.pa).mutation(api.chat.send, { tenantId: w.tenant, conversationId: dmId, body: "hi from P" });
    const xMsg = await asUser(w.t, x).mutation(api.chat.send, { tenantId: w.tenant, conversationId: dmId, body: "hi from X" });
    const paThreadMsg = await asUser(w.t, w.pa).mutation(api.chat.send, { tenantId: w.tenant, conversationId: threadId, body: "loan hi" });
    const xThreadMsg = await asUser(w.t, x).mutation(api.chat.send, { tenantId: w.tenant, conversationId: threadId, body: "loan reply" });
    // P stops being a member; the platform admin has recorded oversight.
    await w.t.run((ctx) => ctx.db.patch(pMembership, { status: "removed" }));
    await asUser(w.t, w.pa).mutation(api.platform.recordOversight, { tenantId: w.tenant });
    return { ...w, x, dmId, threadId, paMsg, xMsg, paThreadMsg, xThreadMsg };
  }

  it("chat.send/report/deleteOwn/markRead on the DM and the loan thread are NOT_FOUND", async () => {
    const s = await seeded();
    const p = asUser(s.t, s.pa);
    const tenantId = s.tenant;
    for (const conversationId of [s.dmId, s.threadId]) {
      await expectCode(p.mutation(api.chat.send, { tenantId, conversationId, body: "nope" }), "NOT_FOUND");
      await expectCode(p.mutation(api.chat.markRead, { tenantId, conversationId }), "NOT_FOUND");
    }
    await expectCode(p.mutation(api.chat.report, { tenantId, messageId: s.xMsg }), "NOT_FOUND");
    await expectCode(p.mutation(api.chat.report, { tenantId, messageId: s.xThreadMsg }), "NOT_FOUND");
    await expectCode(p.mutation(api.chat.deleteOwn, { tenantId, messageId: s.paMsg }), "NOT_FOUND");
    await expectCode(p.mutation(api.chat.deleteOwn, { tenantId, messageId: s.paThreadMsg }), "NOT_FOUND");
  });

  it("reading the unreported DM is NOT_FOUND, while the loan thread is readable through the admin path", async () => {
    const s = await seeded();
    const p = asUser(s.t, s.pa);
    await expectCode(p.query(api.chat.messages, { tenantId: s.tenant, conversationId: s.dmId, paginationOpts: page }), "NOT_FOUND");
    const thread = await p.query(api.chat.messages, { tenantId: s.tenant, conversationId: s.threadId, paginationOpts: page });
    expect(thread.page.length).toBe(2);
  });
});
