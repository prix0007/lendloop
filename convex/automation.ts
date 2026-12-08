/** Owner: integration-backend (task 6.3). Design D8 idempotency; spec overdue-reminders, automation-observability. */
import { internalMutation } from "./lib/functions";
import { notImplementedAs } from "./lib/errors";
import { vAutomationEventBody, vWorkflowErrorBody } from "./lib/contracts";
import { v } from "convex/values";

const vWriteBackResult = v.object({ result: v.union(v.literal("created"), v.literal("duplicate")) });

/** Upsert by idempotencyKey; only failed→sent upgrade allowed. Unknown loanId → throws (http returns 404). */
export const recordEvent = internalMutation({
  args: { body: vAutomationEventBody },
  returns: vWriteBackResult,
  handler: async () => notImplementedAs(vWriteBackResult, "automation.recordEvent"),
});

/** Redacts emails, truncates to 500; tenant resolved from loanId when present. */
export const recordWorkflowError = internalMutation({
  args: { body: vWorkflowErrorBody },
  returns: vWriteBackResult,
  handler: async () => notImplementedAs(vWriteBackResult, "automation.recordWorkflowError"),
});
