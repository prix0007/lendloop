/**
 * Owner: integration-backend (task 6.4). HMAC-verified n8n → Convex endpoints (CONVEX_INBOUND_SECRET).
 * 401 on bad/missing/stale signature (no side effects, no detail); 400 on invalid body or idempotency
 * header ≠ body key; 404 on unknown loanId; 200 JSON otherwise.
 */
import { internal } from "./_generated/api";
import { httpAction } from "./lib/functions";
import {
  ENV,
  HEADERS,
  type AutomationEventBody,
  type OverdueLoansResponse,
  type WorkflowErrorBody,
} from "./lib/contracts";
import { readAppError } from "./lib/errors";
import { verify } from "./lib/hmac";
import { isIsoDate, todayUtc } from "./lib/dates";

/** Write-back bodies are tiny; anything larger is rejected after authentication. */
const MAX_BODY_CHARS = 16_384;
const MAX_KEY_CHARS = 200;
const MAX_ID_CHARS = 64;
const MAX_TEXT_CHARS = 5_000;

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
/** Identical for every authentication failure: no hint about which check failed. */
const unauthorized = () => json(401, { error: "UNAUTHORIZED" });
const badRequest = () => json(400, { error: "BAD_REQUEST" });

/** Reads the raw body and verifies the signature. Returns the raw body, or null on any failure. */
async function authenticate(req: Request): Promise<string | null> {
  const secret = process.env[ENV.convexInboundSecret];
  if (!secret) return null; // fail closed when unconfigured
  const rawBody = req.method === "GET" ? "" : await req.text();
  const result = await verify(secret, {
    timestampHeader: req.headers.get(HEADERS.timestamp),
    signatureHeader: req.headers.get(HEADERS.signature),
    method: req.method,
    // The query string is signed too (overdue-loans paging cursor); POST endpoints have none.
    path: new URL(req.url).pathname + new URL(req.url).search,
    body: rawBody,
  });
  return result.ok ? rawBody : null;
}

function parseObject(raw: string): Record<string, unknown> | null {
  if (raw.length > MAX_BODY_CHARS) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function str(o: Record<string, unknown>, key: string, max: number, required = true): string | undefined | null {
  const val = o[key];
  if (val === undefined) return required ? null : undefined;
  return typeof val === "string" && val.length > 0 && val.length <= max ? val : null;
}

const hasOnly = (o: Record<string, unknown>, allowed: string[]) => Object.keys(o).every((k) => allowed.includes(k));

function parseAutomationEvent(o: Record<string, unknown>): AutomationEventBody | null {
  if (!hasOnly(o, ["idempotencyKey", "loanId", "kind", "status", "channel", "detail"])) return null;
  const idempotencyKey = str(o, "idempotencyKey", MAX_KEY_CHARS);
  const loanId = str(o, "loanId", MAX_ID_CHARS);
  const detail = str(o, "detail", MAX_TEXT_CHARS, false);
  if (!idempotencyKey || !loanId || detail === null) return null;
  if (o.kind !== "reminder" && o.kind !== "notification") return null;
  if (o.status !== "sent" && o.status !== "failed") return null;
  if (o.channel !== "mock" && o.channel !== "email") return null;
  return { idempotencyKey, loanId, kind: o.kind, status: o.status, channel: o.channel, ...(detail ? { detail } : {}) };
}

function parseWorkflowError(o: Record<string, unknown>): WorkflowErrorBody | null {
  if (!hasOnly(o, ["idempotencyKey", "workflowName", "executionId", "lastNodeExecuted", "message", "loanId"])) return null;
  const idempotencyKey = str(o, "idempotencyKey", MAX_KEY_CHARS);
  const workflowName = str(o, "workflowName", 200);
  const executionId = str(o, "executionId", MAX_ID_CHARS);
  const lastNodeExecuted = str(o, "lastNodeExecuted", 200);
  const message = str(o, "message", MAX_TEXT_CHARS);
  const loanId = str(o, "loanId", MAX_ID_CHARS, false);
  if (!idempotencyKey || !workflowName || !executionId || !lastNodeExecuted || !message || loanId === null) return null;
  return { idempotencyKey, workflowName, executionId, lastNodeExecuted, message, ...(loanId ? { loanId } : {}) };
}

/** Maps an app error thrown by an internal mutation to an HTTP status; anything else is an opaque 500. */
function failure(err: unknown): Response {
  const code = readAppError(err)?.code;
  if (code === "NOT_FOUND") return json(404, { error: "NOT_FOUND" });
  if (code === "INVALID_INPUT") return badRequest();
  return json(500, { error: "INTERNAL" });
}

export const overdueLoansHandler = httpAction(async (ctx, req) => {
  if ((await authenticate(req)) === null) return unauthorized();
  const today = todayUtc();
  const params = new URL(req.url).searchParams;
  const afterEndDate = params.get("afterEndDate");
  const afterLoanId = params.get("afterLoanId");
  if ((afterEndDate === null) !== (afterLoanId === null)) return badRequest();
  if (afterEndDate !== null && afterLoanId !== null && (!isIsoDate(afterEndDate) || !afterLoanId || afterLoanId.length > MAX_ID_CHARS)) {
    return badRequest();
  }
  const after = afterEndDate !== null && afterLoanId !== null ? { endDate: afterEndDate, loanId: afterLoanId } : undefined;
  const { loans, nextCursor } = await ctx.runQuery(internal.automation.listOverdue, { today, ...(after ? { after } : {}) });
  const response: OverdueLoansResponse & { nextCursor: { endDate: string; loanId: string } | null } = {
    generatedAt: new Date().toISOString(),
    today,
    loans,
    nextCursor,
  };
  return json(200, response);
});

export const automationEventHandler = httpAction(async (ctx, req) => {
  const raw = await authenticate(req);
  if (raw === null) return unauthorized();
  const obj = parseObject(raw);
  const body = obj && parseAutomationEvent(obj);
  if (!body || req.headers.get(HEADERS.idempotencyKey) !== body.idempotencyKey) return badRequest();
  try {
    return json(200, await ctx.runMutation(internal.automation.recordEvent, { body }));
  } catch (err) {
    return failure(err);
  }
});

export const workflowErrorHandler = httpAction(async (ctx, req) => {
  const raw = await authenticate(req);
  if (raw === null) return unauthorized();
  const obj = parseObject(raw);
  const body = obj && parseWorkflowError(obj);
  if (!body || req.headers.get(HEADERS.idempotencyKey) !== body.idempotencyKey) return badRequest();
  try {
    return json(200, await ctx.runMutation(internal.automation.recordWorkflowError, { body }));
  } catch (err) {
    return failure(err);
  }
});
