/** Owner: integration-backend (task 6.2). Design D6; spec automation-observability. */
import { v } from "convex/values";
import { internalAction, internalMutation } from "./lib/functions";
import { notImplementedAs } from "./lib/errors";

/** Signs + POSTs the payload (10 s timeout) then calls recordResult. */
export const deliver = internalAction({
  args: { outboxId: v.id("outbox") },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "outbox.deliver"),
});

/** 2xx → delivered; else attempts++ and schedule backoff, or `failed` after the last retry (audited). */
export const recordResult = internalMutation({
  args: { outboxId: v.id("outbox"), ok: v.boolean(), error: v.optional(v.string()) },
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "outbox.recordResult"),
});

/** Cron (10 min): re-dispatch `pending` rows whose nextAttemptAt passed by > grace. */
export const sweep = internalMutation({
  args: {},
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "outbox.sweep"),
});
