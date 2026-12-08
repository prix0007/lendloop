/**
 * Owner: integration-backend (task 6.4). HMAC-verified n8n → Convex endpoints (CONVEX_INBOUND_SECRET).
 * 401 on bad/missing/stale signature (no side effects); 400 on invalid body or idempotency
 * header ≠ body key; 404 on unknown loanId; 200 JSON otherwise.
 */
import { httpAction } from "./lib/functions";

const notImplementedResponse = () =>
  new Response(JSON.stringify({ error: "NOT_IMPLEMENTED" }), {
    status: 501,
    headers: { "content-type": "application/json" },
  });

export const overdueLoansHandler = httpAction(async () => notImplementedResponse());
export const automationEventHandler = httpAction(async () => notImplementedResponse());
export const workflowErrorHandler = httpAction(async () => notImplementedResponse());
