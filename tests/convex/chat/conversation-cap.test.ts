/// <reference types="vite/client" />
/**
 * Regression (Wave 2 gate): listConversations / unreadTotal read at most MAX_CONVERSATIONS (100)
 * participant rows. The window must be the NEWEST conversations — reading the index ascending
 * dropped a heavy user's most recent DMs and loan threads from the list and the unread badge.
 */
import { describe, expect, it } from "vitest";
import { asUser, makeT, seedRun } from "../harness";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";

const COUNT = 105;

describe("conversation list cap keeps the newest conversations", () => {
  it("shows the newest DM (and counts its unread) when the user has more than 100", async () => {
    const t = makeT();
    const me = { clerkId: "c_me", email: "me@example.com", firstName: "Me" };
    const { tenantId, oldest, newest } = await seedRun(t, async (ctx) => {
      const now = Date.now();
      const tenantId = await ctx.db.insert("tenants", { slug: "elm", name: "Elm", publicCatalog: false, createdAt: now });
      const meId = await ctx.db.insert("users", { ...me, platformAdmin: false, createdAt: now });
      await ctx.db.insert("memberships", { tenantId, userId: meId, role: "member", trustedLender: false, status: "active", joinedAt: now });
      const convIds: Id<"conversations">[] = [];
      for (let i = 0; i < COUNT; i++) {
        const otherId = await ctx.db.insert("users", {
          clerkId: `c_o${i}`, email: `o${i}@example.com`, firstName: `Other${i}`, platformAdmin: false, createdAt: now,
        });
        await ctx.db.insert("memberships", { tenantId, userId: otherId, role: "member", trustedLender: false, status: "active", joinedAt: now });
        const dmKey = meId < otherId ? `${meId}:${otherId}` : `${otherId}:${meId}`;
        // The newest conversation has one unread message; all older ones are read.
        const last = i === COUNT - 1;
        const conversationId = await ctx.db.insert("conversations", {
          tenantId, kind: "dm", dmKey, lastMessageAt: now + i, messageSeq: last ? 1 : 0, readOnly: false, createdAt: now + i,
        });
        if (last) {
          await ctx.db.insert("messages", {
            tenantId, conversationId, authorId: otherId, body: "hello", createdAt: now + i, reported: false,
          });
        }
        for (const userId of [meId, otherId]) {
          await ctx.db.insert("conversationParticipants", { conversationId, tenantId, userId, lastReadAt: 0, readSeq: 0 });
        }
        convIds.push(conversationId);
      }
      return { tenantId, oldest: convIds[0], newest: convIds[COUNT - 1] };
    });

    const rows = await asUser(t, me).query(api.chat.listConversations, { tenantId });
    const ids = rows.map((r) => r._id);
    expect(ids).toContain(newest);
    expect(ids).not.toContain(oldest);
    expect(await asUser(t, me).query(api.chat.unreadTotal, { tenantId })).toBeGreaterThanOrEqual(1);
  });
});
