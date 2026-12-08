/** Owner: integration-backend (task 6.2). Design D6; spec automation-observability. */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./lib/functions";
import {
  ENV,
  HEADERS,
  OUTBOX_BACKOFF_MS,
  OUTBOX_MAX_ATTEMPTS,
  OUTBOX_SWEEP_GRACE_MS,
  OUTBOX_TIMEOUT_MS,
  keys,
} from "./lib/contracts";
import { sign } from "./lib/hmac";
import { writeAudit } from "./lib/audit";
import { redactText } from "./model/automationText";

/** Rows re-dispatched per sweep run (bounded read). */
const SWEEP_BATCH = 100;
/** A scheduled retry that fires earlier than this before nextAttemptAt is ignored (sweep/retry race). */
const EARLY_TOLERANCE_MS = 5_000;

/** Minimal projection for the action (it has no db access). Never logged. */
export const loadForDelivery = internalQuery({
  args: { outboxId: v.id("outbox") },
  returns: v.union(
    v.null(),
    v.object({ status: v.string(), nextAttemptAt: v.number(), eventId: v.string(), payload: v.any() }),
  ),
  handler: async (ctx, { outboxId }) => {
    const row = await ctx.db.get(outboxId);
    if (!row) return null;
    return { status: row.status, nextAttemptAt: row.nextAttemptAt, eventId: row.eventId, payload: row.payload };
  },
});

/** Signs + POSTs the payload (10 s timeout) then calls recordResult. */
export const deliver = internalAction({
  args: { outboxId: v.id("outbox") },
  returns: v.null(),
  handler: async (ctx, { outboxId }) => {
    const row: {
      status: string;
      nextAttemptAt: number;
      eventId: string;
      payload: unknown;
    } | null = await ctx.runQuery(internal.outbox.loadForDelivery, { outboxId });
    // Already delivered/failed, or a retry that is not due yet (the sweep or another schedule owns it).
    if (!row || row.status !== "pending" || row.nextAttemptAt > Date.now() + EARLY_TOLERANCE_MS) return null;

    const url = process.env[ENV.n8nWebhookUrl];
    const secret = process.env[ENV.n8nInboundSecret];
    if (!url || !secret) {
      await ctx.runMutation(internal.outbox.recordResult, { outboxId, ok: false, error: "automation not configured" });
      return null;
    }

    let error: string | undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OUTBOX_TIMEOUT_MS);
    try {
      const body = JSON.stringify(row.payload);
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = await sign(secret, { timestamp, method: "POST", path: new URL(url).pathname, body });
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [HEADERS.timestamp]: String(timestamp),
          [HEADERS.signature]: signature,
          [HEADERS.idempotencyKey]: row.eventId,
        },
        body,
        signal: controller.signal,
      });
      if (!res.ok) error = `HTTP ${res.status}`;
    } catch (e) {
      // Only a coarse class is kept: URLs, payloads and error text may carry personal data.
      error = controller.signal.aborted ? "timeout" : e instanceof Error && e.name === "TypeError" ? "network error" : "delivery error";
    } finally {
      clearTimeout(timer);
    }
    await ctx.runMutation(internal.outbox.recordResult, { outboxId, ok: error === undefined, error });
    return null;
  },
});

/** 2xx → delivered; else attempts++ and schedule backoff, or `failed` after the last retry (audited). */
export const recordResult = internalMutation({
  args: { outboxId: v.id("outbox"), ok: v.boolean(), error: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { outboxId, ok, error }) => {
    const row = await ctx.db.get(outboxId);
    // A stale result for a row that already settled must not change anything.
    if (!row || row.status !== "pending") return null;
    const now = Date.now();
    const attempts = row.attempts + 1;
    const mirror = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", keys.delivery(row.eventId)))
      .unique();

    if (ok) {
      await ctx.db.patch(outboxId, { status: "delivered", attempts, lastError: undefined });
      if (mirror) await ctx.db.patch(mirror._id, { status: "delivered", detail: undefined, updatedAt: now });
      await writeAudit(ctx, {
        tenantId: row.tenantId,
        action: "outbox.delivered",
        targetType: "outbox",
        targetId: outboxId,
        metadata: { type: row.type, attempts },
      });
      return null;
    }

    const lastError = redactText(error ?? "delivery failed");
    if (attempts >= OUTBOX_MAX_ATTEMPTS) {
      await ctx.db.patch(outboxId, { status: "failed", attempts, lastError });
      if (mirror) await ctx.db.patch(mirror._id, { status: "failed", detail: lastError, updatedAt: now });
      await writeAudit(ctx, {
        tenantId: row.tenantId,
        action: "outbox.failed",
        targetType: "outbox",
        targetId: outboxId,
        metadata: { type: row.type, attempts },
      });
      return null;
    }

    const delay = OUTBOX_BACKOFF_MS[attempts - 1];
    await ctx.db.patch(outboxId, { attempts, lastError, nextAttemptAt: now + delay });
    if (mirror) {
      await ctx.db.patch(mirror._id, { status: "pending", detail: `retrying (attempt ${attempts})`, updatedAt: now });
    }
    await ctx.scheduler.runAfter(delay, internal.outbox.deliver, { outboxId });
    return null;
  },
});

/** Cron (10 min): re-dispatch `pending` rows whose nextAttemptAt passed by > grace. */
export const sweep = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const stuck = await ctx.db
      .query("outbox")
      .withIndex("by_status_next", (q) => q.eq("status", "pending").lt("nextAttemptAt", now - OUTBOX_SWEEP_GRACE_MS))
      .take(SWEEP_BATCH);
    for (const row of stuck) {
      // Pushing nextAttemptAt to now keeps the next sweep from re-dispatching a row that is in flight.
      await ctx.db.patch(row._id, { nextAttemptAt: now });
      await ctx.scheduler.runAfter(0, internal.outbox.deliver, { outboxId: row._id });
    }
    return null;
  },
});
