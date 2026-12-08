/**
 * FROZEN CONTRACT (Wave 0). Wire contracts between Convex and n8n.
 * Specs: loan-notifications (payload allow-list), overdue-reminders, automation-observability,
 * integration-security. n8n/lib/sign.js and the workflow JSON MUST match these shapes exactly.
 */
import { v, type Infer } from "convex/values";
import { vChannel, vLoanEventType } from "./validators";

export const HEADERS = {
  timestamp: "X-LendLoop-Timestamp",
  signature: "X-LendLoop-Signature",
  idempotencyKey: "X-Idempotency-Key",
} as const;

export const SIGNATURE_WINDOW_SECONDS = 300;
export const OUTBOX_TIMEOUT_MS = 10_000;
/** Delay before retry N (1-based): 1m, 5m, 30m, 2h, 6h. After the 5th retry fails → `failed`. */
export const OUTBOX_BACKOFF_MS = [60_000, 300_000, 1_800_000, 7_200_000, 21_600_000] as const;
export const OUTBOX_MAX_ATTEMPTS = 1 + OUTBOX_BACKOFF_MS.length;
export const OUTBOX_SWEEP_GRACE_MS = 5 * 60_000;

export const HTTP_PATHS = {
  overdueLoans: "/n8n/overdue-loans",
  automationEvent: "/n8n/automation-event",
  workflowError: "/n8n/workflow-error",
  clerkWebhook: "/clerk-webhook",
} as const;

/** Convex → n8n (POST N8N_WEBHOOK_URL). EXACT allow-list — spec loan-notifications. */
export const vLoanEventPayload = v.object({
  eventId: v.string(),
  type: vLoanEventType,
  occurredAt: v.string(),
  loan: v.object({ id: v.string(), startDate: v.string(), endDate: v.string() }),
  tool: v.object({ name: v.string() }),
  neighbourhood: v.object({ name: v.string() }),
  recipient: v.object({ email: v.string(), firstName: v.string() }),
  actor: v.object({ firstName: v.string() }),
});
export type LoanEventPayload = Infer<typeof vLoanEventPayload>;

/** n8n → Convex: GET /n8n/overdue-loans response. */
export type OverdueLoansResponse = {
  generatedAt: string;
  today: string;
  loans: Array<{
    loanId: string;
    toolName: string;
    neighbourhoodName: string;
    endDate: string;
    daysOverdue: number;
    borrower: { email: string; firstName: string };
  }>;
};

/** n8n → Convex: POST /n8n/automation-event body. */
export const vAutomationEventBody = v.object({
  idempotencyKey: v.string(),
  loanId: v.string(),
  kind: v.union(v.literal("reminder"), v.literal("notification")),
  status: v.union(v.literal("sent"), v.literal("failed")),
  channel: vChannel,
  detail: v.optional(v.string()),
});
export type AutomationEventBody = Infer<typeof vAutomationEventBody>;

/** n8n → Convex: POST /n8n/workflow-error body. */
export const vWorkflowErrorBody = v.object({
  idempotencyKey: v.string(),
  workflowName: v.string(),
  executionId: v.string(),
  lastNodeExecuted: v.string(),
  message: v.string(),
  loanId: v.optional(v.string()),
});
export type WorkflowErrorBody = Infer<typeof vWorkflowErrorBody>;

export type WriteBackResult = { result: "created" | "duplicate" };

/** Idempotency key builders — the only sanctioned formats. */
export const keys = {
  notify: (eventId: string) => `notify:${eventId}`,
  reminder: (loanId: string, date: string) => `reminder:${loanId}:${date}`,
  workflowError: (executionId: string) => `n8n-error:${executionId}`,
  delivery: (eventId: string) => `delivery:${eventId}`,
} as const;

/** Environment variable names (values never committed). */
export const ENV = {
  n8nWebhookUrl: "N8N_WEBHOOK_URL",
  /** Convex → n8n signing secret. */
  n8nInboundSecret: "N8N_INBOUND_SECRET", // gitleaks:allow (env var name, not a value)
  /** n8n → Convex signing secret. */
  convexInboundSecret: "CONVEX_INBOUND_SECRET", // gitleaks:allow (env var name, not a value)
  clerkWebhookSecret: "CLERK_WEBHOOK_SECRET",
  clerkIssuer: "CLERK_JWT_ISSUER_DOMAIN",
  platformAdminEmails: "PLATFORM_ADMIN_EMAILS",
  /** Dev only: "1" lets N8N_WEBHOOK_URL be http://localhost (otherwise https is required). */
  allowInsecureAutomationUrl: "ALLOW_INSECURE_AUTOMATION_URL",
} as const;
