/**
 * FROZEN CONTRACT (Wave 0). Data model — design.md D4.
 * Rule: every tenant-scoped index starts with `tenantId`.
 */
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  vAutomationKind,
  vAutomationStatus,
  vCategory,
  vChannel,
  vCondition,
  vConversationKind,
  vIsoDate,
  vLoanEventType,
  vLoanStatus,
  vMembershipStatus,
  vOutboxStatus,
  vTenantRequestStatus,
  vTenantRole,
} from "./lib/validators";

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    email: v.string(),
    firstName: v.string(),
    platformAdmin: v.boolean(),
    lastTenantId: v.optional(v.id("tenants")),
    createdAt: v.number(),
    /** Spec onboarding-tour: set when the first-run tour is finished or skipped. */
    tourCompletedAt: v.optional(v.number()),
  })
    .index("by_clerkId", ["clerkId"])
    .index("by_email", ["email"])
    .index("by_platformAdmin", ["platformAdmin"]),

  /** Tombstones of deleted Clerk users: late webhook / ensure calls must not recreate the user (P5). */
  deletedClerkIds: defineTable({
    clerkId: v.string(),
    deletedAt: v.number(),
  }).index("by_clerkId", ["clerkId"]),

  /** Short-lived grant created by platform.recordOversight; requireMember demands it for oversight. */
  oversightGrants: defineTable({
    userId: v.id("users"),
    tenantId: v.id("tenants"),
    expiresAt: v.number(),
  }).index("by_user_tenant", ["userId", "tenantId"]),

  tenants: defineTable({
    slug: v.string(),
    name: v.string(),
    publicCatalog: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_publicCatalog", ["publicCatalog"]),

  /** Neighbourhood requests (change add-neighbourhood-requests). A tenant exists only after approval. */
  tenantRequests: defineTable({
    requesterId: v.id("users"),
    name: v.string(),
    slug: v.string(),
    reason: v.optional(v.string()),
    status: vTenantRequestStatus,
    createdAt: v.number(),
    decidedAt: v.optional(v.number()),
    decidedBy: v.optional(v.id("users")),
    decisionReason: v.optional(v.string()),
    tenantId: v.optional(v.id("tenants")),
  })
    .index("by_status_created", ["status", "createdAt"])
    .index("by_requester_status", ["requesterId", "status"])
    .index("by_requester_created", ["requesterId", "createdAt"])
    .index("by_slug_status", ["slug", "status"]),

  memberships: defineTable({
    tenantId: v.id("tenants"),
    userId: v.id("users"),
    role: vTenantRole,
    trustedLender: v.boolean(),
    status: vMembershipStatus,
    joinedAt: v.number(),
    /** Set when an admin removed/rejected the member: rejoining then always needs approval. */
    removedByAdmin: v.optional(v.boolean()),
  })
    .index("by_tenant_status", ["tenantId", "status"])
    .index("by_tenant_role_status", ["tenantId", "role", "status"])
    .index("by_tenant_user", ["tenantId", "userId"])
    .index("by_user", ["userId"])
    .index("by_user_status", ["userId", "status"]),

  invites: defineTable({
    tenantId: v.id("tenants"),
    tokenHash: v.string(),
    expiresAt: v.number(),
    maxUses: v.optional(v.number()),
    uses: v.number(),
    requiresApproval: v.boolean(),
    revokedAt: v.optional(v.number()),
    createdBy: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_tokenHash", ["tokenHash"])
    .index("by_tenant", ["tenantId"]),

  tools: defineTable({
    tenantId: v.id("tenants"),
    ownerId: v.id("users"),
    name: v.string(),
    category: vCategory,
    condition: vCondition,
    description: v.string(),
    isActive: v.boolean(),
    deletedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
    removalReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_tenant_active_category", ["tenantId", "isActive", "category"])
    .index("by_tenant_owner", ["tenantId", "ownerId"])
    .index("by_tenant_owner_active", ["tenantId", "ownerId", "isActive"])
    // Cross-tenant public catalog; filtered by tenant.publicCatalog at read time.
    .index("by_active", ["isActive"]),

  loans: defineTable({
    tenantId: v.id("tenants"),
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: vIsoDate,
    endDate: vIsoDate,
    status: vLoanStatus,
    createdAt: v.number(),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_tenant_tool_status", ["tenantId", "toolId", "status"])
    .index("by_tenant_borrower", ["tenantId", "borrowerId"])
    .index("by_tenant_borrower_status", ["tenantId", "borrowerId", "status"])
    .index("by_tenant_owner", ["tenantId", "ownerId"])
    .index("by_tenant_owner_status", ["tenantId", "ownerId", "status"])
    .index("by_tenant_status", ["tenantId", "status"])
    .index("by_tenant_created", ["tenantId", "createdAt"])
    // Cross-tenant overdue scan for the platform-level n8n job (design D8).
    .index("by_status_endDate", ["status", "endDate"])
    .index("by_tenant_status_endDate", ["tenantId", "status", "endDate"]),

  conversations: defineTable({
    tenantId: v.id("tenants"),
    kind: vConversationKind,
    loanId: v.optional(v.id("loans")),
    /** `${minUserId}:${maxUserId}` for DMs. */
    dmKey: v.optional(v.string()),
    lastMessageAt: v.number(),
    /** Monotonic message counter for O(1) unread counts; missing = 0. */
    messageSeq: v.optional(v.number()),
    readOnly: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_tenant_kind", ["tenantId", "kind"])
    .index("by_loan", ["loanId"])
    .index("by_tenant_dmKey", ["tenantId", "dmKey"]),

  conversationParticipants: defineTable({
    conversationId: v.id("conversations"),
    tenantId: v.id("tenants"),
    userId: v.id("users"),
    lastReadAt: v.number(),
    /** Highest messageSeq the user has read; missing on legacy rows (bounded scan fallback). */
    readSeq: v.optional(v.number()),
  })
    .index("by_user_tenant", ["userId", "tenantId"])
    .index("by_conversation_user", ["conversationId", "userId"]),

  messages: defineTable({
    conversationId: v.id("conversations"),
    tenantId: v.id("tenants"),
    authorId: v.id("users"),
    body: v.string(),
    createdAt: v.number(),
    deletedAt: v.optional(v.number()),
    hiddenBy: v.optional(v.id("users")),
    reported: v.boolean(),
  })
    .index("by_conversation_created", ["conversationId", "createdAt"])
    .index("by_tenant_reported", ["tenantId", "reported"])
    .index("by_conversation_reported", ["conversationId", "reported"]),

  blocks: defineTable({
    tenantId: v.id("tenants"),
    blockerId: v.id("users"),
    blockedId: v.id("users"),
    createdAt: v.number(),
  }).index("by_pair", ["tenantId", "blockerId", "blockedId"]),

  outbox: defineTable({
    tenantId: v.id("tenants"),
    eventId: v.string(),
    type: vLoanEventType,
    loanId: v.id("loans"),
    /** Recipient user, so account deletion can find and scrub their rows (C1.1, P4.3). */
    recipientId: v.optional(v.id("users")),
    /** Acting user (first name appears in the payload); scrubbed on account deletion. */
    actorId: v.optional(v.id("users")),
    /** Allow-listed LoanEventPayload (lib/contracts.ts), built at write time. */
    payload: v.any(),
    status: vOutboxStatus,
    attempts: v.number(),
    nextAttemptAt: v.number(),
    lastError: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_status_next", ["status", "nextAttemptAt"])
    .index("by_tenant_status", ["tenantId", "status"])
    .index("by_eventId", ["eventId"])
    .index("by_recipient", ["recipientId"])
    .index("by_actor", ["actorId"]),

  automationEvents: defineTable({
    tenantId: v.optional(v.id("tenants")),
    idempotencyKey: v.string(),
    loanId: v.optional(v.id("loans")),
    kind: vAutomationKind,
    status: vAutomationStatus,
    channel: v.optional(vChannel),
    detail: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_key", ["idempotencyKey"])
    .index("by_loan_created", ["loanId", "createdAt"])
    .index("by_tenant_kind_created", ["tenantId", "kind", "createdAt"])
    .index("by_kind_created", ["kind", "createdAt"]),

  auditLog: defineTable({
    tenantId: v.optional(v.id("tenants")),
    actorId: v.optional(v.id("users")),
    action: v.string(),
    targetType: v.string(),
    targetId: v.string(),
    metadata: v.optional(v.any()),
    at: v.number(),
  })
    .index("by_tenant_at", ["tenantId", "at"])
    .index("by_target", ["targetType", "targetId"])
    .index("by_at", ["at"]),
});
