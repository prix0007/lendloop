/** Owner: chat-backend (tasks 7.1–7.5). Spec: realtime-chat; design D17. Never emits outbox events. */
import { v } from "convex/values";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { mutation, query } from "./lib/functions";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { conflict, forbidden, invalidInput, notFound, rateLimited } from "./lib/errors";
import { loadConversationAs, requireMember, requireTenantAdmin, type TenantViewer } from "./lib/auth";
import { writeAudit } from "./lib/audit";
import { rateLimiter } from "./lib/rateLimits";
import { LIMITS } from "./lib/validators";
import { vConversationRow, vMessageView, vReportedMessage } from "./lib/views";
import type { ConversationRow } from "./lib/views";

type Ctx = QueryCtx | MutationCtx;

/** Upper bound of conversations read per listing (participant rows). */
const MAX_CONVERSATIONS = 100;
/** Shared budget of message docs scanned (legacy rows without readSeq) across one listing. */
const UNREAD_SCAN_BUDGET = 5000;
const MAX_REPORTED = 100;

const dmKeyOf = (a: Id<"users">, b: Id<"users">) => (a < b ? `${a}:${b}` : `${b}:${a}`);

function otherOfDm(conv: Doc<"conversations">, me: Id<"users">): Id<"users"> | null {
  if (!conv.dmKey) return null;
  const other = conv.dmKey.split(":").find((id) => id !== me);
  return (other as Id<"users"> | undefined) ?? null;
}

async function isBlockedEitherWay(ctx: Ctx, tenantId: Id<"tenants">, a: Id<"users">, b: Id<"users">): Promise<boolean> {
  const ab = await ctx.db
    .query("blocks")
    .withIndex("by_pair", (q) => q.eq("tenantId", tenantId).eq("blockerId", a).eq("blockedId", b))
    .first();
  if (ab) return true;
  const ba = await ctx.db
    .query("blocks")
    .withIndex("by_pair", (q) => q.eq("tenantId", tenantId).eq("blockerId", b).eq("blockedId", a))
    .first();
  return ba !== null;
}

async function isActiveMember(ctx: Ctx, tenantId: Id<"tenants">, userId: Id<"users">): Promise<boolean> {
  const m = await ctx.db
    .query("memberships")
    .withIndex("by_tenant_user", (q) => q.eq("tenantId", tenantId).eq("userId", userId))
    .unique();
  return m !== null && m.status === "active";
}

/**
 * Unread badge value (capped at LIMITS.unreadCap). Fixed cost via per-conversation sequence numbers:
 * messageSeq (conversation) minus readSeq (participant); missing values count as 0. Legacy
 * participants (no readSeq) fall back to a bounded scan of at most unreadCap+1 messages, charged
 * against `budget`; once the budget is spent the badge shows the cap.
 */
async function countUnread(
  ctx: Ctx,
  conv: Doc<"conversations">,
  part: Doc<"conversationParticipants"> | undefined,
  me: Id<"users">,
  since: number,
  budget: { left: number },
): Promise<number> {
  if (part?.readSeq !== undefined) {
    return Math.min(Math.max((conv.messageSeq ?? 0) - part.readSeq, 0), LIMITS.unreadCap);
  }
  if (budget.left <= 0) return LIMITS.unreadCap;
  const take = LIMITS.unreadCap + 1;
  const rows = await ctx.db
    .query("messages")
    .withIndex("by_conversation_created", (q) => q.eq("conversationId", conv._id).gt("createdAt", since))
    .take(take);
  budget.left -= rows.length;
  let n = 0;
  for (const m of rows) {
    if (m.authorId !== me && m.deletedAt === undefined && m.hiddenBy === undefined) n++;
  }
  return Math.min(n, LIMITS.unreadCap);
}

async function firstNameOf(ctx: Ctx, cache: Map<string, string>, userId: Id<"users">): Promise<string> {
  const hit = cache.get(userId);
  if (hit !== undefined) return hit;
  const u = await ctx.db.get(userId);
  const name = u?.firstName ?? "Former member";
  cache.set(userId, name);
  return name;
}

/** Rows for every conversation the viewer takes part in (never admin-only visibility). */
async function buildRows(ctx: Ctx, tenantId: Id<"tenants">, viewer: TenantViewer): Promise<ConversationRow[]> {
  const me = viewer.user._id;
  const rows: ConversationRow[] = [];
  const cache = new Map<string, string>();
  const seen = new Set<string>();

  const parts = await ctx.db
    .query("conversationParticipants")
    .withIndex("by_user_tenant", (q) => q.eq("userId", me).eq("tenantId", tenantId))
    .order("desc") // newest conversations first, so the cap drops the oldest, never the newest
    .take(MAX_CONVERSATIONS);
  const partOf = new Map<string, Doc<"conversationParticipants">>(parts.map((p) => [p.conversationId, p]));

  const convs: Doc<"conversations">[] = [];
  if (viewer.membership) {
    const channel = await ctx.db
      .query("conversations")
      .withIndex("by_tenant_kind", (q) => q.eq("tenantId", tenantId).eq("kind", "channel"))
      .first();
    if (channel) convs.push(channel);
  }
  for (const p of parts) {
    const c = await ctx.db.get(p.conversationId);
    if (c && c.tenantId === tenantId) convs.push(c);
  }

  // Newest first, so the shared scan budget goes to the most active conversations.
  convs.sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  const budget = { left: UNREAD_SCAN_BUDGET };

  for (const conv of convs) {
    if (seen.has(conv._id)) continue;
    seen.add(conv._id);
    let title = "Neighbourhood channel";
    let otherUserId: Id<"users"> | null = null;
    let blocked = false;
    let blockedByMe = false;
    if (conv.kind === "loan") {
      const loan = conv.loanId ? await ctx.db.get(conv.loanId) : null;
      if (!loan || loan.tenantId !== tenantId) continue;
      const tool = await ctx.db.get(loan.toolId);
      title = tool?.name ?? "Loan";
    } else if (conv.kind === "dm") {
      otherUserId = otherOfDm(conv, me);
      if (!otherUserId) continue;
      title = await firstNameOf(ctx, cache, otherUserId);
      const mine = await ctx.db
        .query("blocks")
        .withIndex("by_pair", (q) => q.eq("tenantId", tenantId).eq("blockerId", me).eq("blockedId", otherUserId!))
        .first();
      blockedByMe = mine !== null;
      blocked = blockedByMe || (await isBlockedEitherWay(ctx, tenantId, me, otherUserId));
    }
    const part = partOf.get(conv._id);
    const since = part?.lastReadAt ?? viewer.membership?.joinedAt ?? 0;
    rows.push({
      _id: conv._id,
      kind: conv.kind,
      title,
      loanId: conv.loanId ?? null,
      otherUserId,
      lastMessageAt: conv.lastMessageAt,
      unread: await countUnread(ctx, conv, part, me, since, budget),
      readOnly: conv.readOnly,
      blocked,
      blockedByMe,
    });
  }
  rows.sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  return rows;
}

async function loadMessageIn(ctx: Ctx, tenantId: Id<"tenants">, messageId: Id<"messages">): Promise<Doc<"messages">> {
  const message = await ctx.db.get(messageId);
  if (!message || message.tenantId !== tenantId) throw notFound("Message");
  return message;
}

/** Channel + caller's loan threads + DMs in the tenant, newest activity first, with unread (≤99). */
export const listConversations = query({
  args: { tenantId: v.id("tenants") },
  returns: v.array(vConversationRow),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    return buildRows(ctx, args.tenantId, viewer);
  },
});

/**
 * Paginated (50/page, newest first). Returns PaginationResult<MessageView> (lib/views vMessageView).
 * Hidden/deleted bodies are replaced server-side with "".
 */
export const messages = query({
  args: { tenantId: v.id("tenants"), conversationId: v.id("conversations"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(vMessageView),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    await loadConversationAs(ctx, args.tenantId, args.conversationId, viewer, "read");
    const numItems = Math.min(Math.max(args.paginationOpts.numItems, 1), LIMITS.messagesPageSize);
    const result = await ctx.db
      .query("messages")
      .withIndex("by_conversation_created", (q) => q.eq("conversationId", args.conversationId))
      .order("desc")
      .paginate({ ...args.paginationOpts, numItems });
    const cache = new Map<string, string>();
    const page = [];
    for (const m of result.page) {
      const state = m.hiddenBy !== undefined ? "hidden" : m.deletedAt !== undefined ? "deleted" : "visible";
      page.push({
        _id: m._id,
        authorId: m.authorId,
        authorFirstName: await firstNameOf(ctx, cache, m.authorId),
        body: state === "visible" ? m.body : "",
        createdAt: m.createdAt,
        state: state as "visible" | "deleted" | "hidden",
        isMine: m.authorId === viewer.user._id,
      });
    }
    return { ...result, page };
  },
});

/** Total unread across the tenant's conversations for the nav badge (each conversation capped at 99). */
export const unreadTotal = query({
  args: { tenantId: v.id("tenants") },
  returns: v.number(),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    // Only participant rows, conversations and the channel are needed (no loan/tool/block/name reads).
    const me = viewer.user._id;
    const parts = await ctx.db
      .query("conversationParticipants")
      .withIndex("by_user_tenant", (q) => q.eq("userId", me).eq("tenantId", args.tenantId))
      .order("desc") // same newest-first window as listConversations
      .take(MAX_CONVERSATIONS);
    const partOf = new Map<string, Doc<"conversationParticipants">>(parts.map((p) => [p.conversationId, p]));
    const convs = new Map<string, Doc<"conversations">>();
    if (viewer.membership) {
      const channel = await ctx.db
        .query("conversations")
        .withIndex("by_tenant_kind", (q) => q.eq("tenantId", args.tenantId).eq("kind", "channel"))
        .first();
      if (channel) convs.set(channel._id, channel);
    }
    for (const p of parts) {
      const c = await ctx.db.get(p.conversationId);
      if (c && c.tenantId === args.tenantId) convs.set(c._id, c);
    }
    const ordered = [...convs.values()].sort((a, b) => b.lastMessageAt - a.lastMessageAt);
    const budget = { left: UNREAD_SCAN_BUDGET };
    let total = 0;
    for (const conv of ordered) {
      const part = partOf.get(conv._id);
      const since = part?.lastReadAt ?? viewer.membership?.joinedAt ?? 0;
      total += await countUnread(ctx, conv, part, me, since, budget);
    }
    return total;
  },
});

/** 1–2000 chars trimmed; rate limit chatSend; CONFLICT if readOnly; FORBIDDEN if DM blocked. */
export const send = mutation({
  args: { tenantId: v.id("tenants"), conversationId: v.id("conversations"), body: v.string() },
  returns: v.id("messages"),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const conv = await loadConversationAs(ctx, args.tenantId, args.conversationId, viewer, "post");
    if (conv.readOnly) throw conflict("This conversation is read-only");
    const body = args.body.trim();
    if (body.length < LIMITS.message.min || body.length > LIMITS.message.max) {
      throw invalidInput("body", `Message must be ${LIMITS.message.min}–${LIMITS.message.max} characters`);
    }
    const me = viewer.user._id;
    if (conv.kind === "dm") {
      const other = otherOfDm(conv, me);
      if (!other) throw notFound("Conversation");
      if (await isBlockedEitherWay(ctx, args.tenantId, me, other)) throw forbidden("You can't message this member");
      if (!(await isActiveMember(ctx, args.tenantId, other))) throw conflict("This member is no longer in the neighbourhood");
    }
    const status = await rateLimiter.limit(ctx, "chatSend", { key: me });
    if (!status.ok) throw rateLimited("You're sending messages too quickly");

    const now = Date.now();
    const messageId = await ctx.db.insert("messages", {
      conversationId: conv._id,
      tenantId: args.tenantId,
      authorId: me,
      body,
      createdAt: now,
      reported: false,
    });
    const seq = (conv.messageSeq ?? 0) + 1;
    await ctx.db.patch(conv._id, { lastMessageAt: now, messageSeq: seq });
    // The sender has by definition read up to their own message (keeps it out of their unread count).
    await setReadState(ctx, args.tenantId, conv._id, me, now, seq);
    return messageId;
  },
});

/** Upsert the participant row with the read watermark (channel rows are created lazily). */
async function setReadState(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  conversationId: Id<"conversations">,
  userId: Id<"users">,
  now: number,
  readSeq: number,
): Promise<void> {
  const row = await ctx.db
    .query("conversationParticipants")
    .withIndex("by_conversation_user", (q) => q.eq("conversationId", conversationId).eq("userId", userId))
    .first();
  if (row) await ctx.db.patch(row._id, { lastReadAt: now, readSeq });
  else await ctx.db.insert("conversationParticipants", { conversationId, tenantId, userId, lastReadAt: now, readSeq });
}

export const markRead = mutation({
  args: { tenantId: v.id("tenants"), conversationId: v.id("conversations") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const conv = await loadConversationAs(ctx, args.tenantId, args.conversationId, viewer, "post");
    const me = viewer.user._id;
    const now = Date.now();
    await setReadState(ctx, args.tenantId, conv._id, me, now, conv.messageSeq ?? 0);
    return null;
  },
});

/** Get-or-create the DM with another active member of the same tenant (dmKey). */
export const openDm = mutation({
  args: { tenantId: v.id("tenants"), otherUserId: v.id("users") },
  returns: v.id("conversations"),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    // A platform admin in oversight has no membership and cannot be a DM participant.
    if (!viewer.membership) throw notFound("Member");
    const me = viewer.user._id;
    if (args.otherUserId === me) throw invalidInput("otherUserId", "You can't message yourself");
    if (!(await isActiveMember(ctx, args.tenantId, args.otherUserId))) throw notFound("Member");

    const dmKey = dmKeyOf(me, args.otherUserId);
    const existing = await ctx.db
      .query("conversations")
      .withIndex("by_tenant_dmKey", (q) => q.eq("tenantId", args.tenantId).eq("dmKey", dmKey))
      .first();
    if (existing) return existing._id;

    const now = Date.now();
    const conversationId = await ctx.db.insert("conversations", {
      tenantId: args.tenantId,
      kind: "dm",
      dmKey,
      lastMessageAt: now,
      readOnly: false,
      createdAt: now,
    });
    for (const userId of [me, args.otherUserId]) {
      await ctx.db.insert("conversationParticipants", { conversationId, tenantId: args.tenantId, userId, lastReadAt: now, readSeq: 0 });
    }
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: me,
      action: "chat.dm_opened",
      targetType: "conversation",
      targetId: conversationId,
    });
    return conversationId;
  },
});

export const deleteOwn = mutation({
  args: { tenantId: v.id("tenants"), messageId: v.id("messages") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const message = await loadMessageIn(ctx, args.tenantId, args.messageId);
    if (message.authorId !== viewer.user._id) throw notFound("Message");
    await loadConversationAs(ctx, args.tenantId, message.conversationId, viewer, "post");
    if (message.deletedAt !== undefined) return null;
    // Reported text is kept as moderation evidence (never served to clients); otherwise erase it.
    await ctx.db.patch(message._id, { deletedAt: Date.now(), ...(message.reported ? {} : { body: "" }) });
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: viewer.user._id,
      action: "chat.message_deleted",
      targetType: "message",
      targetId: message._id,
      metadata: { conversationId: message.conversationId },
    });
    return null;
  },
});

/** Participant reports a message (unlocks admin review for DMs). Audited. */
export const report = mutation({
  args: { tenantId: v.id("tenants"), messageId: v.id("messages") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const message = await loadMessageIn(ctx, args.tenantId, args.messageId);
    await loadConversationAs(ctx, args.tenantId, message.conversationId, viewer, "post");
    if (message.authorId === viewer.user._id) throw invalidInput("messageId", "You can't report your own message");
    if (message.reported) return null;
    await ctx.db.patch(message._id, { reported: true });
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: viewer.user._id,
      action: "chat.message_reported",
      targetType: "message",
      targetId: message._id,
      metadata: { conversationId: message.conversationId },
    });
    return null;
  },
});

export const block = mutation({
  args: { tenantId: v.id("tenants"), userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const me = viewer.user._id;
    if (args.userId === me) throw invalidInput("userId", "You can't block yourself");
    if (!viewer.membership || !(await isActiveMember(ctx, args.tenantId, args.userId))) throw notFound("Member");
    const existing = await ctx.db
      .query("blocks")
      .withIndex("by_pair", (q) => q.eq("tenantId", args.tenantId).eq("blockerId", me).eq("blockedId", args.userId))
      .first();
    if (existing) return null;
    await ctx.db.insert("blocks", { tenantId: args.tenantId, blockerId: me, blockedId: args.userId, createdAt: Date.now() });
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: me,
      action: "chat.user_blocked",
      targetType: "user",
      targetId: args.userId,
    });
    return null;
  },
});

export const unblock = mutation({
  args: { tenantId: v.id("tenants"), userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx, args.tenantId);
    const me = viewer.user._id;
    const existing = await ctx.db
      .query("blocks")
      .withIndex("by_pair", (q) => q.eq("tenantId", args.tenantId).eq("blockerId", me).eq("blockedId", args.userId))
      .first();
    // Design D2: a missing or foreign target is NOT_FOUND (same answer for both, so no oracle).
    if (!existing) throw notFound("Block");
    await ctx.db.delete(existing._id);
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: me,
      action: "chat.user_unblocked",
      targetType: "user",
      targetId: args.userId,
    });
    return null;
  },
});

/** Tenant admin moderation queue. */
export const listReported = query({
  args: { tenantId: v.id("tenants") },
  returns: v.array(vReportedMessage),
  handler: async (ctx, args) => {
    await requireTenantAdmin(ctx, args.tenantId);
    const reported = await ctx.db
      .query("messages")
      .withIndex("by_tenant_reported", (q) => q.eq("tenantId", args.tenantId).eq("reported", true))
      .order("desc")
      .take(MAX_REPORTED);
    const cache = new Map<string, string>();
    const out = [];
    for (const m of reported) {
      const conv = await ctx.db.get(m.conversationId);
      if (!conv || conv.tenantId !== args.tenantId) continue;
      const hidden = m.hiddenBy !== undefined;
      out.push({
        messageId: m._id,
        conversationId: m.conversationId,
        conversationKind: conv.kind,
        authorFirstName: await firstNameOf(ctx, cache, m.authorId),
        body: hidden || m.deletedAt !== undefined ? "" : m.body,
        createdAt: m.createdAt,
        hidden,
      });
    }
    return out;
  },
});

/** Tenant admin: hide a loan-thread/channel message or a reported DM message. Audited. */
export const hide = mutation({
  args: { tenantId: v.id("tenants"), messageId: v.id("messages") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireTenantAdmin(ctx, args.tenantId);
    const message = await loadMessageIn(ctx, args.tenantId, args.messageId);
    const conv = await loadConversationAs(ctx, args.tenantId, message.conversationId, viewer, "moderate");
    // DMs: only the reported message itself may be hidden.
    if (conv.kind === "dm" && !message.reported) throw notFound("Message");
    if (message.hiddenBy !== undefined) return null;
    await ctx.db.patch(message._id, { hiddenBy: viewer.user._id });
    await writeAudit(ctx, {
      tenantId: args.tenantId,
      actorId: viewer.user._id,
      action: "chat.message_hidden",
      targetType: "message",
      targetId: message._id,
      metadata: { conversationId: message.conversationId, kind: conv.kind, oversight: viewer.oversight },
    });
    return null;
  },
});
