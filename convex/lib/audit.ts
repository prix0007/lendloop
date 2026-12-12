/**
 * FROZEN CONTRACT (Wave 0). Append-only audit trail — spec admin-moderation "Audit trail",
 * role-management "Role changes are audited". No public function may patch/delete auditLog.
 */
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

export type AuditEntry = {
  tenantId?: Id<"tenants">;
  /** Omit for system actions (cron, n8n write-backs). */
  actorId?: Id<"users">;
  /** dotted verb, e.g. "loan.approved", "member.role_changed", "chat.message_hidden" */
  action: string;
  targetType: "tool" | "loan" | "membership" | "user" | "tenant" | "invite" | "message" | "outbox" | "conversation" | "tenantRequest";
  targetId: string;
  /** Small, non-sensitive context (old/new values). Never message bodies or emails. */
  metadata?: Record<string, unknown>;
};

export async function writeAudit(ctx: MutationCtx, entry: AuditEntry): Promise<void> {
  await ctx.db.insert("auditLog", { ...entry, at: Date.now() });
}
