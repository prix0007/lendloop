/**
 * Owner: auth-roles (task 2.2). Svix-verified Clerk webhook (CLERK_WEBHOOK_SECRET).
 * user.created/updated → internal.users.upsertFromClerk; user.deleted → internal.users.removeFromClerk.
 * Bad/missing signature → 401, no writes.
 */
import { httpAction } from "./lib/functions";

export const clerkWebhookHandler = httpAction(
  async () =>
    new Response(JSON.stringify({ error: "NOT_IMPLEMENTED" }), {
      status: 501,
      headers: { "content-type": "application/json" },
    }),
);
