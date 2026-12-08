/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { makeT, asUser, type T } from "../harness";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { createLoanThread, ensureChannel, closeLoanThread } from "../../../convex/model/chatThreads";

type U = { id: Id<"users">; clerkId: string; email: string; firstName: string };

async function seed(t: T) {
  return t.run(async (ctx) => {
    const now = Date.now();
    const mkUser = async (n: string, platformAdmin = false): Promise<U> => {
      const clerkId = `c_${n}`;
      const email = `${n}@example.com`;
      const id = await ctx.db.insert("users", { clerkId, email, firstName: n, platformAdmin, createdAt: now });
      return { id, clerkId, email, firstName: n };
    };
    const tenantId = await ctx.db.insert("tenants", { slug: "elm", name: "Elm", publicCatalog: false, createdAt: now });
    const otherTenant = await ctx.db.insert("tenants", { slug: "oak", name: "Oak", publicCatalog: false, createdAt: now });
    const join = async (u: U, tid: Id<"tenants">, role: "member" | "admin" = "member", status: "active" | "removed" = "active") =>
      ctx.db.insert("memberships", { tenantId: tid, userId: u.id, role, trustedLender: false, status, joinedAt: now - 1000 });
    const owner = await mkUser("owner");
    const borrower = await mkUser("borrower");
    const outsider = await mkUser("outsider");
    const admin = await mkUser("admin");
    const removed = await mkUser("removed");
    const foreign = await mkUser("foreign");
    const platform = await mkUser("platform", true);
    for (const tid of [tenantId, otherTenant]) {
      await ctx.db.insert("oversightGrants", { userId: platform.id, tenantId: tid, expiresAt: now + 60 * 60 * 1000 });
    }
    await join(owner, tenantId);
    await join(borrower, tenantId);
    await join(outsider, tenantId);
    await join(admin, tenantId, "admin");
    await join(removed, tenantId, "member", "removed");
    await join(foreign, otherTenant);
    const toolId = await ctx.db.insert("tools", {
      tenantId,
      ownerId: owner.id,
      name: "Drill",
      category: "other",
      condition: "good",
      description: "d",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    const loanId = await ctx.db.insert("loans", {
      tenantId,
      toolId,
      ownerId: owner.id,
      borrowerId: borrower.id,
      startDate: "2030-01-01",
      endDate: "2030-01-02",
      status: "pending",
      createdAt: now,
    });
    const loan = (await ctx.db.get(loanId))!;
    const threadId = await createLoanThread(ctx, loan);
    const channelId = await ensureChannel(ctx, tenantId);
    return { owner, borrower, outsider, admin, removed, foreign, platform, tenantId, otherTenant, loanId, threadId, channelId };
  });
}

const page = { numItems: 50, cursor: null };

async function code(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return (e as { data?: { code?: string } }).data?.code ?? "UNKNOWN";
  }
  return "OK";
}

describe("chat access", () => {
  it("outsider, removed member, foreign-tenant user get NOT_FOUND on a loan thread", async () => {
    const t = makeT();
    const s = await seed(t);
    for (const u of [s.outsider, s.removed, s.foreign]) {
      const c = asUser(t, u);
      expect(await code(c.query(api.chat.messages, { tenantId: s.tenantId, conversationId: s.threadId, paginationOpts: page }))).toBe("NOT_FOUND");
      expect(await code(c.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.threadId, body: "hi" }))).toBe("NOT_FOUND");
    }
    expect(
      await code(asUser(t, s.outsider).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.threadId, body: "hi" })),
    ).toBe("NOT_FOUND");
  });

  it("removed member loses channel access", async () => {
    const t = makeT();
    const s = await seed(t);
    expect(
      await code(asUser(t, s.removed).query(api.chat.messages, { tenantId: s.tenantId, conversationId: s.channelId, paginationOpts: page })),
    ).toBe("NOT_FOUND");
  });

  it("owner and borrower can read and post; admin can read a loan thread but not post", async () => {
    const t = makeT();
    const s = await seed(t);
    await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.threadId, body: "pickup at 5" });
    const seen = await asUser(t, s.borrower).query(api.chat.messages, { tenantId: s.tenantId, conversationId: s.threadId, paginationOpts: page });
    expect(seen.page.map((m) => m.body)).toEqual(["pickup at 5"]);
    const adminSees = await asUser(t, s.admin).query(api.chat.messages, { tenantId: s.tenantId, conversationId: s.threadId, paginationOpts: page });
    expect(adminSees.page).toHaveLength(1);
    expect(
      await code(asUser(t, s.admin).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.threadId, body: "x" })),
    ).toBe("NOT_FOUND");
  });

  it("wrong tenantId with a foreign conversation is NOT_FOUND", async () => {
    const t = makeT();
    const s = await seed(t);
    expect(
      await code(asUser(t, s.foreign).query(api.chat.messages, { tenantId: s.otherTenant, conversationId: s.threadId, paginationOpts: page })),
    ).toBe("NOT_FOUND");
  });

  it("unauthenticated is rejected", async () => {
    const t = makeT();
    const s = await seed(t);
    expect(await code(t.query(api.chat.unreadTotal, { tenantId: s.tenantId }))).toBe("UNAUTHENTICATED");
  });
});

describe("direct messages", () => {
  it("one DM per pair, regardless of who opens it; validates the other user", async () => {
    const t = makeT();
    const s = await seed(t);
    const a = await asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.borrower.id });
    const b = await asUser(t, s.borrower).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.owner.id });
    const c = await asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.borrower.id });
    expect(a).toBe(b);
    expect(a).toBe(c);
    expect(await code(asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.owner.id }))).toBe("INVALID_INPUT");
    expect(await code(asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.removed.id }))).toBe("NOT_FOUND");
    expect(await code(asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.foreign.id }))).toBe("NOT_FOUND");
  });

  it("a third member cannot read a DM; admin cannot until a message is reported", async () => {
    const t = makeT();
    const s = await seed(t);
    const dm = await asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.borrower.id });
    const msg = await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: dm, body: "secret" });
    for (const u of [s.outsider, s.admin, s.platform]) {
      expect(await code(asUser(t, u).query(api.chat.messages, { tenantId: s.tenantId, conversationId: dm, paginationOpts: page }))).toBe("NOT_FOUND");
    }
    await asUser(t, s.borrower).mutation(api.chat.report, { tenantId: s.tenantId, messageId: msg });
    const adminView = await asUser(t, s.admin).query(api.chat.messages, { tenantId: s.tenantId, conversationId: dm, paginationOpts: page });
    expect(adminView.page).toHaveLength(1);
    // still cannot post
    expect(await code(asUser(t, s.admin).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: dm, body: "x" }))).toBe("NOT_FOUND");
  });

  it("blocked in either direction -> FORBIDDEN, nothing delivered; unblock restores", async () => {
    const t = makeT();
    const s = await seed(t);
    const dm = await asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.borrower.id });
    await asUser(t, s.borrower).mutation(api.chat.block, { tenantId: s.tenantId, userId: s.owner.id });
    await asUser(t, s.borrower).mutation(api.chat.block, { tenantId: s.tenantId, userId: s.owner.id }); // idempotent
    expect(await code(asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: dm, body: "hi" }))).toBe("FORBIDDEN");
    expect(await code(asUser(t, s.borrower).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: dm, body: "hi" }))).toBe("FORBIDDEN");
    const rows = await asUser(t, s.owner).query(api.chat.listConversations, { tenantId: s.tenantId });
    expect(rows.find((r) => r._id === dm)?.blocked).toBe(true);
    expect(await asUser(t, s.borrower).query(api.chat.unreadTotal, { tenantId: s.tenantId })).toBe(0);
    // blocks do not affect loan threads or channels
    await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.threadId, body: "still ok" });
    await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "still ok" });
    await asUser(t, s.borrower).mutation(api.chat.unblock, { tenantId: s.tenantId, userId: s.owner.id });
    await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: dm, body: "hi" });
    const audits = await t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(audits.filter((a) => a.action === "chat.user_blocked")).toHaveLength(1);
    expect(audits.filter((a) => a.action === "chat.user_unblocked")).toHaveLength(1);
  });

  it("block rejects self and non-members", async () => {
    const t = makeT();
    const s = await seed(t);
    expect(await code(asUser(t, s.owner).mutation(api.chat.block, { tenantId: s.tenantId, userId: s.owner.id }))).toBe("INVALID_INPUT");
    expect(await code(asUser(t, s.owner).mutation(api.chat.block, { tenantId: s.tenantId, userId: s.foreign.id }))).toBe("NOT_FOUND");
  });

  it("DM with a member who has since been removed is CONFLICT", async () => {
    const t = makeT();
    const s = await seed(t);
    const dm = await asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.borrower.id });
    await t.run(async (ctx) => {
      const m = await ctx.db
        .query("memberships")
        .withIndex("by_tenant_user", (q) => q.eq("tenantId", s.tenantId).eq("userId", s.borrower.id))
        .unique();
      await ctx.db.patch(m!._id, { status: "removed" });
    });
    expect(await code(asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: dm, body: "hi" }))).toBe("CONFLICT");
  });
});

describe("send content rules", () => {
  it("trims, accepts 1..2000, rejects empty/whitespace and 2001", async () => {
    const t = makeT();
    const s = await seed(t);
    const c = asUser(t, s.owner);
    const id = await c.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "  hello  " });
    const got = await t.run((ctx) => ctx.db.get(id));
    expect(got?.body).toBe("hello");
    await c.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "a".repeat(2000) });
    expect(await code(c.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "a".repeat(2001) }))).toBe("INVALID_INPUT");
    expect(await code(c.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "   " }))).toBe("INVALID_INPUT");
    expect(await code(c.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "" }))).toBe("INVALID_INPUT");
  });

  it("markup is stored and returned as literal text", async () => {
    const t = makeT();
    const s = await seed(t);
    const c = asUser(t, s.owner);
    const body = "<img src=x onerror=alert(1)>";
    await c.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body });
    const r = await c.query(api.chat.messages, { tenantId: s.tenantId, conversationId: s.channelId, paginationOpts: page });
    expect(r.page[0].body).toBe(body);
  });

  it("31st message within a minute is RATE_LIMITED", async () => {
    const t = makeT();
    const s = await seed(t);
    const c = asUser(t, s.owner);
    for (let i = 0; i < 30; i++) {
      await c.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: `m${i}` });
    }
    expect(await code(c.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "31" }))).toBe("RATE_LIMITED");
    // other users are unaffected
    await asUser(t, s.borrower).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "ok" });
  });

  it("closed loan thread is read-only (CONFLICT) and updates lastMessageAt otherwise", async () => {
    const t = makeT();
    const s = await seed(t);
    const before = (await t.run((ctx) => ctx.db.get(s.threadId)))!.lastMessageAt;
    await new Promise((r) => setTimeout(r, 5));
    await asUser(t, s.borrower).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.threadId, body: "hi" });
    const after = (await t.run((ctx) => ctx.db.get(s.threadId)))!.lastMessageAt;
    expect(after).toBeGreaterThan(before);
    await t.run((ctx) => closeLoanThread(ctx, s.loanId));
    expect(await code(asUser(t, s.borrower).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.threadId, body: "late" }))).toBe("CONFLICT");
    // still readable
    const r = await asUser(t, s.borrower).query(api.chat.messages, { tenantId: s.tenantId, conversationId: s.threadId, paginationOpts: page });
    expect(r.page).toHaveLength(1);
  });

  it("messages are paginated newest first, capped at 50 per page", async () => {
    const t = makeT();
    const s = await seed(t);
    await t.run(async (ctx) => {
      for (let i = 0; i < 60; i++) {
        await ctx.db.insert("messages", {
          conversationId: s.channelId,
          tenantId: s.tenantId,
          authorId: s.owner.id,
          body: `m${i}`,
          createdAt: 1000 + i,
          reported: false,
        });
      }
    });
    const c = asUser(t, s.borrower);
    const p1 = await c.query(api.chat.messages, { tenantId: s.tenantId, conversationId: s.channelId, paginationOpts: { numItems: 500, cursor: null } });
    expect(p1.page).toHaveLength(50);
    expect(p1.page[0].body).toBe("m59");
    expect(p1.page[0].isMine).toBe(false);
    expect(p1.page[0].authorFirstName).toBe("owner");
    const p2 = await c.query(api.chat.messages, { tenantId: s.tenantId, conversationId: s.channelId, paginationOpts: { numItems: 50, cursor: p1.continueCursor } });
    expect(p2.page).toHaveLength(10);
  });
});

describe("unread", () => {
  it("counts others' messages, clears on markRead, caps at 99, totals across conversations", async () => {
    const t = makeT();
    const s = await seed(t);
    const dm = await asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.borrower.id });
    const a = asUser(t, s.owner);
    const b = asUser(t, s.borrower);
    await new Promise((r) => setTimeout(r, 5));
    await a.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: dm, body: "one" });
    await a.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: dm, body: "two" });
    expect(await b.query(api.chat.unreadTotal, { tenantId: s.tenantId })).toBe(2);
    expect(await a.query(api.chat.unreadTotal, { tenantId: s.tenantId })).toBe(0);
    const rows = await b.query(api.chat.listConversations, { tenantId: s.tenantId });
    const row = rows.find((r) => r._id === dm)!;
    expect(row).toMatchObject({ kind: "dm", title: "owner", otherUserId: s.owner.id, unread: 2, blocked: false, readOnly: false, loanId: null });
    await new Promise((r) => setTimeout(r, 5));
    await b.mutation(api.chat.markRead, { tenantId: s.tenantId, conversationId: dm });
    expect(await b.query(api.chat.unreadTotal, { tenantId: s.tenantId })).toBe(0);

    // channel: lazy participant row; unread since join
    await a.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "hello all" });
    expect(await b.query(api.chat.unreadTotal, { tenantId: s.tenantId })).toBe(1);
    await b.mutation(api.chat.markRead, { tenantId: s.tenantId, conversationId: s.channelId });
    expect(await b.query(api.chat.unreadTotal, { tenantId: s.tenantId })).toBe(0);

    await t.run(async (ctx) => {
      for (let i = 0; i < 150; i++) {
        await ctx.db.insert("messages", {
          conversationId: s.threadId,
          tenantId: s.tenantId,
          authorId: s.owner.id,
          body: "x",
          createdAt: Date.now() + 10 + i,
          reported: false,
        });
      }
      // Raw inserts must keep the sequence counter in step (chat.send does this in production).
      const conv = (await ctx.db.get(s.threadId))!;
      await ctx.db.patch(s.threadId, { messageSeq: (conv.messageSeq ?? 0) + 150 });
    });
    const capped = (await b.query(api.chat.listConversations, { tenantId: s.tenantId })).find((r) => r._id === s.threadId)!;
    expect(capped.unread).toBe(99);
    expect(capped.title).toBe("Drill");
    expect(capped.loanId).toBe(s.loanId);
  });

  it("unread stays bounded and capped with many large unread conversations; own messages never count", async () => {
    const t = makeT();
    const s = await seed(t);
    const body = "y".repeat(2000);
    await t.run(async (ctx) => {
      const now = Date.now();
      for (let c = 0; c < 60; c++) {
        const other = await ctx.db.insert("users", { clerkId: `c_x${c}`, email: `x${c}@e.com`, firstName: `x${c}`, platformAdmin: false, createdAt: now });
        await ctx.db.insert("memberships", { tenantId: s.tenantId, userId: other, role: "member", trustedLender: false, status: "active", joinedAt: now - 1000 });
        const dmKey = s.borrower.id < other ? `${s.borrower.id}:${other}` : `${other}:${s.borrower.id}`;
        const conv = await ctx.db.insert("conversations", { tenantId: s.tenantId, kind: "dm", dmKey, lastMessageAt: now + c, readOnly: false, createdAt: now, ...(c < 30 ? { messageSeq: 150 } : {}) });
        // Half the rows are "modern" (readSeq), half legacy (scan fallback).
        await ctx.db.insert("conversationParticipants", { conversationId: conv, tenantId: s.tenantId, userId: s.borrower.id, lastReadAt: 0, ...(c < 30 ? { readSeq: 0 } : {}) });
        for (let i = 0; i < 150; i++) {
          await ctx.db.insert("messages", { conversationId: conv, tenantId: s.tenantId, authorId: other, body, createdAt: now + 1 + i, reported: false });
        }
      }
    });
    const b = asUser(t, s.borrower);
    const rows = await b.query(api.chat.listConversations, { tenantId: s.tenantId });
    const dms = rows.filter((r) => r.kind === "dm");
    expect(dms).toHaveLength(60);
    for (const r of dms) expect(r.unread).toBe(99);
    expect(await b.query(api.chat.unreadTotal, { tenantId: s.tenantId })).toBeGreaterThanOrEqual(60 * 99);

    // Own messages never count as unread for the sender.
    const mine = await asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.outsider.id });
    const o = asUser(t, s.owner);
    for (let i = 0; i < 3; i++) await o.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: mine, body: `m${i}` });
    const ownRow = (await o.query(api.chat.listConversations, { tenantId: s.tenantId })).find((r) => r._id === mine)!;
    expect(ownRow.unread).toBe(0);
    const theirRow = (await asUser(t, s.outsider).query(api.chat.listConversations, { tenantId: s.tenantId })).find((r) => r._id === mine)!;
    expect(theirRow.unread).toBe(3);
  }, 60_000);

  it("blockedByMe is true only for the blocker", async () => {
    const t = makeT();
    const s = await seed(t);
    const dm = await asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.borrower.id });
    await asUser(t, s.owner).mutation(api.chat.block, { tenantId: s.tenantId, userId: s.borrower.id });
    const find = async (u: typeof s.owner) =>
      (await asUser(t, u).query(api.chat.listConversations, { tenantId: s.tenantId })).find((r) => r._id === dm)!;
    expect(await find(s.owner)).toMatchObject({ blocked: true, blockedByMe: true });
    expect(await find(s.borrower)).toMatchObject({ blocked: true, blockedByMe: false });
  });

  it("outsider list excludes other people's loan threads and DMs; sorted by recent activity", async () => {
    const t = makeT();
    const s = await seed(t);
    await asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.borrower.id });
    const rows = await asUser(t, s.outsider).query(api.chat.listConversations, { tenantId: s.tenantId });
    expect(rows.map((r) => r.kind)).toEqual(["channel"]);
    const ownerRows = await asUser(t, s.owner).query(api.chat.listConversations, { tenantId: s.tenantId });
    expect(ownerRows).toHaveLength(3);
    for (let i = 1; i < ownerRows.length; i++) expect(ownerRows[i - 1].lastMessageAt).toBeGreaterThanOrEqual(ownerRows[i].lastMessageAt);
  });

  it("markRead on a conversation the caller cannot access is NOT_FOUND", async () => {
    const t = makeT();
    const s = await seed(t);
    expect(await code(asUser(t, s.outsider).mutation(api.chat.markRead, { tenantId: s.tenantId, conversationId: s.threadId }))).toBe("NOT_FOUND");
  });
});

describe("moderation", () => {
  it("admin hides a channel message: body never returned, audited, idempotent", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "rude words" });
    expect(await code(asUser(t, s.owner).mutation(api.chat.hide, { tenantId: s.tenantId, messageId: id }))).toBe("FORBIDDEN");
    await asUser(t, s.admin).mutation(api.chat.hide, { tenantId: s.tenantId, messageId: id });
    await asUser(t, s.admin).mutation(api.chat.hide, { tenantId: s.tenantId, messageId: id });
    for (const u of [s.borrower, s.owner, s.admin]) {
      const r = await asUser(t, u).query(api.chat.messages, { tenantId: s.tenantId, conversationId: s.channelId, paginationOpts: page });
      expect(r.page[0]).toMatchObject({ state: "hidden", body: "" });
      expect(JSON.stringify(r)).not.toContain("rude words");
    }
    const audits = await t.run((ctx) => ctx.db.query("auditLog").collect());
    const hidden = audits.filter((a) => a.action === "chat.message_hidden");
    expect(hidden).toHaveLength(1);
    expect(JSON.stringify(hidden)).not.toContain("rude words");
    expect(hidden[0].actorId).toBe(s.admin.id);
  });

  it("admin can hide loan-thread messages; cannot hide in an unreported DM; foreign admin NOT_FOUND", async () => {
    const t = makeT();
    const s = await seed(t);
    const lm = await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.threadId, body: "x" });
    await asUser(t, s.admin).mutation(api.chat.hide, { tenantId: s.tenantId, messageId: lm });
    const dm = await asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.borrower.id });
    const m1 = await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: dm, body: "one" });
    const m2 = await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: dm, body: "two" });
    expect(await code(asUser(t, s.admin).mutation(api.chat.hide, { tenantId: s.tenantId, messageId: m1 }))).toBe("NOT_FOUND");
    await asUser(t, s.borrower).mutation(api.chat.report, { tenantId: s.tenantId, messageId: m1 });
    await asUser(t, s.admin).mutation(api.chat.hide, { tenantId: s.tenantId, messageId: m1 });
    // only the reported message may be hidden in a DM
    expect(await code(asUser(t, s.admin).mutation(api.chat.hide, { tenantId: s.tenantId, messageId: m2 }))).toBe("NOT_FOUND");
    expect(await code(asUser(t, s.foreign).mutation(api.chat.hide, { tenantId: s.tenantId, messageId: m1 }))).toBe("NOT_FOUND");
  });

  it("report: participants only, not own message, audited once, no body in audit; listReported admin-only", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.threadId, body: "sensitive text" });
    expect(await code(asUser(t, s.outsider).mutation(api.chat.report, { tenantId: s.tenantId, messageId: id }))).toBe("NOT_FOUND");
    expect(await code(asUser(t, s.owner).mutation(api.chat.report, { tenantId: s.tenantId, messageId: id }))).toBe("INVALID_INPUT");
    await asUser(t, s.borrower).mutation(api.chat.report, { tenantId: s.tenantId, messageId: id });
    await asUser(t, s.borrower).mutation(api.chat.report, { tenantId: s.tenantId, messageId: id });
    const audits = await t.run((ctx) => ctx.db.query("auditLog").collect());
    const rep = audits.filter((a) => a.action === "chat.message_reported");
    expect(rep).toHaveLength(1);
    expect(JSON.stringify(rep)).not.toContain("sensitive text");

    expect(await code(asUser(t, s.owner).query(api.chat.listReported, { tenantId: s.tenantId }))).toBe("FORBIDDEN");
    expect(await code(asUser(t, s.foreign).query(api.chat.listReported, { tenantId: s.tenantId }))).toBe("NOT_FOUND");
    const list = await asUser(t, s.admin).query(api.chat.listReported, { tenantId: s.tenantId });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ messageId: id, conversationKind: "loan", authorFirstName: "owner", body: "sensitive text", hidden: false });

    await asUser(t, s.admin).mutation(api.chat.hide, { tenantId: s.tenantId, messageId: id });
    const after = await asUser(t, s.admin).query(api.chat.listReported, { tenantId: s.tenantId });
    expect(after[0]).toMatchObject({ hidden: true, body: "" });
  });

  it("deleteOwn: author only, shows deleted without body, audited, idempotent", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "oops" });
    expect(await code(asUser(t, s.borrower).mutation(api.chat.deleteOwn, { tenantId: s.tenantId, messageId: id }))).toBe("NOT_FOUND");
    expect(await code(asUser(t, s.admin).mutation(api.chat.deleteOwn, { tenantId: s.tenantId, messageId: id }))).toBe("NOT_FOUND");
    await asUser(t, s.owner).mutation(api.chat.deleteOwn, { tenantId: s.tenantId, messageId: id });
    await asUser(t, s.owner).mutation(api.chat.deleteOwn, { tenantId: s.tenantId, messageId: id });
    const r = await asUser(t, s.borrower).query(api.chat.messages, { tenantId: s.tenantId, conversationId: s.channelId, paginationOpts: page });
    expect(r.page[0]).toMatchObject({ state: "deleted", body: "" });
    const audits = await t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(audits.filter((a) => a.action === "chat.message_deleted")).toHaveLength(1);
    const row = await t.run((ctx) => ctx.db.get(id));
    expect(row?.body).toBe("");
  });

  it("deleting a reported message keeps evidence server-side but never serves it", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "evidence" });
    await asUser(t, s.borrower).mutation(api.chat.report, { tenantId: s.tenantId, messageId: id });
    await asUser(t, s.owner).mutation(api.chat.deleteOwn, { tenantId: s.tenantId, messageId: id });
    const list = await asUser(t, s.admin).query(api.chat.listReported, { tenantId: s.tenantId });
    expect(list[0].body).toBe("");
    const r = await asUser(t, s.borrower).query(api.chat.messages, { tenantId: s.tenantId, conversationId: s.channelId, paginationOpts: page });
    expect(JSON.stringify(r)).not.toContain("evidence");
  });

  it("platform admin in oversight can read channel and moderate, but cannot post or open DMs", async () => {
    const t = makeT();
    const s = await seed(t);
    const id = await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "x" });
    const p = asUser(t, s.platform);
    expect((await p.query(api.chat.messages, { tenantId: s.tenantId, conversationId: s.channelId, paginationOpts: page })).page).toHaveLength(1);
    expect(await p.query(api.chat.unreadTotal, { tenantId: s.tenantId })).toBe(0);
    expect(await code(p.mutation(api.chat.send, { tenantId: s.tenantId, conversationId: s.channelId, body: "x" }))).toBe("NOT_FOUND");
    expect(await code(p.mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.owner.id }))).toBe("NOT_FOUND");
    await p.mutation(api.chat.hide, { tenantId: s.tenantId, messageId: id });
  });
});

describe("chat stays inside the app", () => {
  it("sending messages creates no outbox row and no outbound fetch", async () => {
    const t = makeT();
    const s = await seed(t);
    const calls: unknown[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = ((...args: unknown[]) => {
      calls.push(args);
      return Promise.reject(new Error("unexpected fetch"));
    }) as typeof fetch;
    try {
      const dm = await asUser(t, s.owner).mutation(api.chat.openDm, { tenantId: s.tenantId, otherUserId: s.borrower.id });
      for (const conversationId of [s.threadId, s.channelId, dm]) {
        const id = await asUser(t, s.owner).mutation(api.chat.send, { tenantId: s.tenantId, conversationId, body: "hello" });
        await asUser(t, s.borrower).mutation(api.chat.report, { tenantId: s.tenantId, messageId: id });
      }
      await asUser(t, s.borrower).mutation(api.chat.markRead, { tenantId: s.tenantId, conversationId: dm });
      await t.finishAllScheduledFunctions(() => {});
    } finally {
      globalThis.fetch = original;
    }
    expect(calls).toHaveLength(0);
    const outbox = await t.run((ctx) => ctx.db.query("outbox").collect());
    expect(outbox).toHaveLength(0);
  });
});
