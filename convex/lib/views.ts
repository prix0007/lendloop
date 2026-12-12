/**
 * FROZEN CONTRACT (Wave 0). Return shapes (DTOs) of public functions. UI agents build against
 * these; backend agents MUST return exactly these shapes (enforced by `returns` validators).
 * Data minimisation (design D21): no emails except where noted (platform search only).
 */
import { v, type Infer } from "convex/values";
import {
  vAutomationKind,
  vAutomationStatus,
  vAvailability,
  vCategory,
  vChannel,
  vCondition,
  vConversationKind,
  vLoanStatus,
  vMembershipStatus,
  vTenantRequestStatus,
  vTenantRole,
} from "./validators";

export const vPublicTool = v.object({ name: v.string(), category: vCategory });

export const vMe = v.object({
  _id: v.id("users"),
  firstName: v.string(),
  email: v.string(),
  platformAdmin: v.boolean(),
  lastTenantSlug: v.union(v.string(), v.null()),
  /** Spec onboarding-tour: false until the first-run tour is finished or skipped. */
  tourCompleted: v.boolean(),
});

export const vTenantContext = v.object({
  _id: v.id("tenants"),
  slug: v.string(),
  name: v.string(),
  publicCatalog: v.boolean(),
  viewerRole: v.union(vTenantRole, v.null()),
  oversight: v.boolean(),
  trustedLender: v.boolean(),
});

export const vMyMembership = v.object({
  tenantId: v.id("tenants"),
  slug: v.string(),
  name: v.string(),
  role: vTenantRole,
  status: vMembershipStatus,
  trustedLender: v.boolean(),
});

/** A user's own neighbourhood request (change add-neighbourhood-requests). */
export const vMyTenantRequest = v.object({
  _id: v.id("tenantRequests"),
  name: v.string(),
  slug: v.string(),
  status: vTenantRequestStatus,
  createdAt: v.number(),
  decidedAt: v.optional(v.number()),
  decisionReason: v.optional(v.string()),
  /** Set once approved, so the requester can open it. */
  tenantSlug: v.optional(v.string()),
});

/** Platform-admin review row: request fields plus the requester's first name and email (design R6). */
export const vPendingTenantRequest = v.object({
  _id: v.id("tenantRequests"),
  name: v.string(),
  slug: v.string(),
  reason: v.optional(v.string()),
  createdAt: v.number(),
  requesterFirstName: v.string(),
  requesterEmail: v.string(),
});

export const vToolCard = v.object({
  _id: v.id("tools"),
  name: v.string(),
  category: vCategory,
  condition: vCondition,
  description: v.string(),
  ownerFirstName: v.string(),
  ownerTrusted: v.boolean(),
  isMine: v.boolean(),
  availability: vAvailability,
  /** set when availability is on_loan or overdue */
  onLoanUntil: v.union(v.string(), v.null()),
});

export const vActivityItem = v.object({
  kind: vAutomationKind,
  status: vAutomationStatus,
  channel: v.union(vChannel, v.null()),
  detail: v.union(v.string(), v.null()),
  at: v.number(),
});

export const vLoanView = v.object({
  _id: v.id("loans"),
  toolId: v.id("tools"),
  toolName: v.string(),
  ownerFirstName: v.string(),
  borrowerFirstName: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  status: vLoanStatus,
  overdue: v.boolean(),
  createdAt: v.number(),
  decidedAt: v.union(v.number(), v.null()),
  returnedAt: v.union(v.number(), v.null()),
  conversationId: v.union(v.id("conversations"), v.null()),
  lastActivity: v.union(vActivityItem, v.null()),
});

export const vIncoming = v.object({
  pending: v.array(vLoanView),
  approved: v.array(vLoanView),
  closed: v.array(vLoanView),
});

export const vMemberRow = v.object({
  membershipId: v.id("memberships"),
  userId: v.id("users"),
  firstName: v.string(),
  role: vTenantRole,
  trustedLender: v.boolean(),
  status: vMembershipStatus,
  joinedAt: v.number(),
});

export const vDirectoryEntry = v.object({ userId: v.id("users"), firstName: v.string() });

export const vInviteRow = v.object({
  _id: v.id("invites"),
  expiresAt: v.number(),
  maxUses: v.union(v.number(), v.null()),
  uses: v.number(),
  requiresApproval: v.boolean(),
  revokedAt: v.union(v.number(), v.null()),
  createdAt: v.number(),
  active: v.boolean(),
});

export const vPlatformTenantRow = v.object({
  _id: v.id("tenants"),
  slug: v.string(),
  name: v.string(),
  publicCatalog: v.boolean(),
  activeMembers: v.number(),
  adminFirstNames: v.array(v.string()),
});

/** Platform-admin user search: the ONLY DTO that carries email (design D21). */
export const vUserSearchRow = v.object({
  _id: v.id("users"),
  email: v.string(),
  firstName: v.string(),
  platformAdmin: v.boolean(),
});

export const vConversationRow = v.object({
  _id: v.id("conversations"),
  kind: vConversationKind,
  /** "Neighbourhood channel" | tool name for loan threads | other member's first name for DMs */
  title: v.string(),
  loanId: v.union(v.id("loans"), v.null()),
  otherUserId: v.union(v.id("users"), v.null()),
  lastMessageAt: v.number(),
  /** capped at 99 (render "99+") */
  unread: v.number(),
  readOnly: v.boolean(),
  /** dm only: true if either side blocked the other */
  blocked: v.boolean(),
  /** dm only: true if the viewer is the blocker (only then may they unblock) */
  blockedByMe: v.boolean(),
});

export const vMessageView = v.object({
  _id: v.id("messages"),
  authorId: v.id("users"),
  authorFirstName: v.string(),
  /** "" when state !== "visible" — hidden/deleted text never leaves the server */
  body: v.string(),
  createdAt: v.number(),
  state: v.union(v.literal("visible"), v.literal("deleted"), v.literal("hidden")),
  isMine: v.boolean(),
});

export const vReportedMessage = v.object({
  messageId: v.id("messages"),
  conversationId: v.id("conversations"),
  conversationKind: vConversationKind,
  authorFirstName: v.string(),
  body: v.string(),
  createdAt: v.number(),
  hidden: v.boolean(),
});

export const vAdminLoanView = v.object({
  _id: v.id("loans"),
  toolName: v.string(),
  ownerFirstName: v.string(),
  borrowerFirstName: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  status: vLoanStatus,
  overdue: v.boolean(),
  createdAt: v.number(),
});

export const vFailedDelivery = v.object({
  outboxId: v.id("outbox"),
  tenantId: v.id("tenants"),
  loanId: v.id("loans"),
  type: v.string(),
  attempts: v.number(),
  lastError: v.union(v.string(), v.null()),
  createdAt: v.number(),
});

export const vWorkflowErrorRow = v.object({
  _id: v.id("automationEvents"),
  tenantId: v.union(v.id("tenants"), v.null()),
  detail: v.union(v.string(), v.null()),
  createdAt: v.number(),
});

export const vFailedAutomation = v.object({
  failedDeliveries: v.array(vFailedDelivery),
  workflowErrors: v.array(vWorkflowErrorRow),
});

export const vAuditRow = v.object({
  _id: v.id("auditLog"),
  tenantId: v.union(v.id("tenants"), v.null()),
  actorFirstName: v.union(v.string(), v.null()),
  action: v.string(),
  targetType: v.string(),
  targetId: v.string(),
  metadata: v.union(v.any(), v.null()),
  at: v.number(),
});

const lendingFigures = {
  loans: v.object({
    pending: v.number(),
    approved: v.number(),
    returned: v.number(),
    declined: v.number(),
    cancelled: v.number(),
  }),
  onLoan: v.number(),
  overdue: v.number(),
  requestsLast7d: v.number(),
  remindersLast7d: v.number(),
  failedDeliveries: v.number(),
  workflowErrorsLast7d: v.number(),
  lastReminderRunAt: v.union(v.number(), v.null()),
};

export const vTenantDashboard = v.object({
  activeMembers: v.number(),
  pendingMembers: v.number(),
  activeListings: v.number(),
  ...lendingFigures,
});

export const vPlatformDashboard = v.object({
  tenants: v.number(),
  /** true when more tenants exist than were counted (show "100+") */
  tenantsSaturated: v.boolean(),
  users: v.number(),
  /** true when more users exist than were counted (show "5000+") */
  usersSaturated: v.boolean(),
  totals: v.object({
    activeMembers: v.number(),
    pendingMembers: v.number(),
    activeListings: v.number(),
    ...lendingFigures,
  }),
  perTenant: v.array(
    v.object({
      tenantId: v.id("tenants"),
      slug: v.string(),
      name: v.string(),
      activeMembers: v.number(),
      overdue: v.number(),
      failedDeliveries: v.number(),
      workflowErrorsLast7d: v.number(),
    }),
  ),
});

export type PublicTool = Infer<typeof vPublicTool>;
export type Me = Infer<typeof vMe>;
export type TenantContext = Infer<typeof vTenantContext>;
export type MyMembership = Infer<typeof vMyMembership>;
export type ToolCard = Infer<typeof vToolCard>;
export type ActivityItem = Infer<typeof vActivityItem>;
export type LoanView = Infer<typeof vLoanView>;
export type Incoming = Infer<typeof vIncoming>;
export type MemberRow = Infer<typeof vMemberRow>;
export type DirectoryEntry = Infer<typeof vDirectoryEntry>;
export type InviteRow = Infer<typeof vInviteRow>;
export type PlatformTenantRow = Infer<typeof vPlatformTenantRow>;
export type UserSearchRow = Infer<typeof vUserSearchRow>;
export type MyTenantRequest = Infer<typeof vMyTenantRequest>;
export type PendingTenantRequest = Infer<typeof vPendingTenantRequest>;
export type ConversationRow = Infer<typeof vConversationRow>;
export type MessageView = Infer<typeof vMessageView>;
export type ReportedMessage = Infer<typeof vReportedMessage>;
export type AdminLoanView = Infer<typeof vAdminLoanView>;
export type FailedAutomation = Infer<typeof vFailedAutomation>;
export type AuditRow = Infer<typeof vAuditRow>;
export type TenantDashboard = Infer<typeof vTenantDashboard>;
export type PlatformDashboard = Infer<typeof vPlatformDashboard>;
