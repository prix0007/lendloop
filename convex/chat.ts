/** Owner: chat-backend (tasks 7.1–7.5). Spec: realtime-chat; design D17. Never emits outbox events. */
import { v } from "convex/values";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { mutation, query } from "./lib/functions";
import { notImplementedAs } from "./lib/errors";
import { vConversationRow, vMessageView, vReportedMessage } from "./lib/views";

/** Channel + caller's loan threads + DMs in the tenant, newest activity first, with unread (≤99). */
export const listConversations = query({
  args: { tenantId: v.id("tenants") },
  returns: v.array(vConversationRow),
  handler: async () => notImplementedAs(v.array(vConversationRow), "chat.listConversations"),
});

/**
 * Paginated (50/page, newest first). Returns PaginationResult<MessageView> (lib/views vMessageView).
 * Hidden/deleted bodies are replaced server-side with "".
 */
export const messages = query({
  args: { tenantId: v.id("tenants"), conversationId: v.id("conversations"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(vMessageView),
  handler: async () => notImplementedAs(paginationResultValidator(vMessageView), "chat.messages"),
});

/** Total unread across the tenant's conversations for the nav badge (each conversation capped at 99). */
export const unreadTotal = query({
  args: { tenantId: v.id("tenants") },
  returns: v.number(),
  handler: async () => notImplementedAs(v.number(), "chat.unreadTotal"),
});

/** 1–2000 chars trimmed; rate limit chatSend; CONFLICT if readOnly; FORBIDDEN if DM blocked. */
export const send = mutation({
  args: { tenantId: v.id("tenants"), conversationId: v.id("conversations"), body: v.string() },
  returns: v.id("messages"),
  handler: async () => notImplementedAs(v.id("messages"), "chat.send"),
});

export const markRead = mutation({
  args: { tenantId: v.id("tenants"), conversationId: v.id("conversations") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "chat.markRead"),
});

/** Get-or-create the DM with another active member of the same tenant (dmKey). */
export const openDm = mutation({
  args: { tenantId: v.id("tenants"), otherUserId: v.id("users") },
  returns: v.id("conversations"),
  handler: async () => notImplementedAs(v.id("conversations"), "chat.openDm"),
});

export const deleteOwn = mutation({
  args: { tenantId: v.id("tenants"), messageId: v.id("messages") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "chat.deleteOwn"),
});

/** Participant reports a message (unlocks admin review for DMs). Audited. */
export const report = mutation({
  args: { tenantId: v.id("tenants"), messageId: v.id("messages") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "chat.report"),
});

export const block = mutation({
  args: { tenantId: v.id("tenants"), userId: v.id("users") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "chat.block"),
});

export const unblock = mutation({
  args: { tenantId: v.id("tenants"), userId: v.id("users") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "chat.unblock"),
});

/** Tenant admin moderation queue. */
export const listReported = query({
  args: { tenantId: v.id("tenants") },
  returns: v.array(vReportedMessage),
  handler: async () => notImplementedAs(v.array(vReportedMessage), "chat.listReported"),
});

/** Tenant admin: hide a loan-thread/channel message or a reported DM message. Audited. */
export const hide = mutation({
  args: { tenantId: v.id("tenants"), messageId: v.id("messages") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "chat.hide"),
});
