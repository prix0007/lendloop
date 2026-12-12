/**
 * FROZEN CONTRACT (Wave 0). Shared enums and input limits.
 * Specs: tool-listings, tool-lending, tenancy, realtime-chat, admin-moderation.
 */
import { v, type Infer } from "convex/values";

export const CATEGORIES = [
  "power_tools",
  "hand_tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "automotive",
  "other",
] as const;
export const CONDITIONS = ["new", "good", "fair", "worn"] as const;
export const LOAN_STATUSES = ["pending", "approved", "declined", "cancelled", "returned"] as const;

export const vCategory = v.union(
  v.literal("power_tools"),
  v.literal("hand_tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("cleaning"),
  v.literal("automotive"),
  v.literal("other"),
);
export const vCondition = v.union(v.literal("new"), v.literal("good"), v.literal("fair"), v.literal("worn"));
export const vLoanStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);
export const vTenantRole = v.union(v.literal("admin"), v.literal("member"));
export const vMembershipStatus = v.union(v.literal("active"), v.literal("pending"), v.literal("removed"));
export const vConversationKind = v.union(v.literal("loan"), v.literal("channel"), v.literal("dm"));
export const vOutboxStatus = v.union(v.literal("pending"), v.literal("delivered"), v.literal("failed"));
export const vAutomationKind = v.union(
  v.literal("notification"),
  v.literal("reminder"),
  v.literal("workflow_error"),
  v.literal("delivery"),
);
export const vAutomationStatus = v.union(
  v.literal("sent"),
  v.literal("failed"),
  v.literal("pending"),
  v.literal("delivered"),
);
export const vChannel = v.union(v.literal("mock"), v.literal("email"));
export const vLoanEventType = v.union(
  v.literal("loan.requested"),
  v.literal("loan.approved"),
  v.literal("loan.declined"),
  v.literal("loan.cancelled"),
  v.literal("loan.returned"),
);
/** Neighbourhood request lifecycle: pending -> approved | rejected | withdrawn. */
export const vTenantRequestStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("rejected"),
  v.literal("withdrawn"),
);
export type TenantRequestStatus = Infer<typeof vTenantRequestStatus>;
/** Derived (never stored) availability shown in browse views. */
export const vAvailability = v.union(v.literal("available"), v.literal("on_loan"), v.literal("overdue"));
/** YYYY-MM-DD, UTC. Format is checked at runtime by lib/dates.ts `assertIsoDate`. */
export const vIsoDate = v.string();

export type Category = Infer<typeof vCategory>;
export type Condition = Infer<typeof vCondition>;
export type LoanStatus = Infer<typeof vLoanStatus>;
export type TenantRole = Infer<typeof vTenantRole>;
export type MembershipStatus = Infer<typeof vMembershipStatus>;
export type ConversationKind = Infer<typeof vConversationKind>;
export type LoanEventType = Infer<typeof vLoanEventType>;
export type Availability = Infer<typeof vAvailability>;

/** Input limits (characters, after trim). Enforced server-side; mirrored in UI. */
export const LIMITS = {
  toolName: { min: 1, max: 80 },
  toolDescription: { min: 1, max: 500 },
  removalReason: { min: 1, max: 200 },
  tenantName: { min: 1, max: 80 },
  tenantSlug: { min: 3, max: 40, pattern: /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/ },
  tenantRequestReason: { max: 300 },
  tenantRequestDecisionReason: { max: 200 },
  message: { min: 1, max: 2000 },
  automationDetail: { max: 500 },
  loanMaxDays: 30,
  loanMaxLeadDays: 90,
  inviteMaxTtlDays: 7,
  publicCatalogMax: 200,
  overdueBatchMax: 200,
  messagesPageSize: 50,
  unreadCap: 99,
  /** Active listings one member may hold per neighbourhood (keeps removal/withdrawal bounded). */
  maxActiveToolsPerMember: 100,
} as const;

/** Rate limits (design D10). Keys are used with @convex-dev/rate-limiter. */
export const RATE_LIMITS = {
  loanRequest: { perUser: 10, periodMs: 60 * 60 * 1000 },
  chatSend: { perUser: 30, periodMs: 60 * 1000 },
  inviteRedeem: { perUser: 10, periodMs: 60 * 60 * 1000 },
  toolCreate: { perUser: 20, periodMs: 60 * 60 * 1000 },
  tenantRequest: { perUser: 3, periodMs: 24 * 60 * 60 * 1000 },
} as const;
