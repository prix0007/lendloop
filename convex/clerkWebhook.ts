/**
 * Owner: auth-roles (task 2.2). Svix-verified Clerk webhook (CLERK_WEBHOOK_SECRET).
 * user.created/updated → internal.users.upsertFromClerk; user.deleted → internal.users.removeFromClerk.
 * Bad/missing signature → 401, no writes.
 */
import { Webhook } from "svix";
import { httpAction } from "./lib/functions";
import { internal } from "./_generated/api";
import { ENV } from "./lib/contracts";

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type ClerkUserData = {
  id?: unknown;
  first_name?: unknown;
  username?: unknown;
  primary_email_address_id?: unknown;
  email_addresses?: unknown;
};

function primaryEmail(data: ClerkUserData): string {
  if (!Array.isArray(data.email_addresses)) return "";
  const rows = data.email_addresses as Array<{ id?: unknown; email_address?: unknown }>;
  const primary = rows.find((r) => r.id === data.primary_email_address_id) ?? rows[0];
  return primary && typeof primary.email_address === "string" ? primary.email_address : "";
}

export const clerkWebhookHandler = httpAction(async (ctx, request) => {
  const secret = process.env[ENV.clerkWebhookSecret];
  if (!secret) return json(500, { error: "NOT_CONFIGURED" });

  const svixId = request.headers.get("svix-id");
  const svixTimestamp = request.headers.get("svix-timestamp");
  const svixSignature = request.headers.get("svix-signature");
  if (!svixId || !svixTimestamp || !svixSignature) return json(401, { error: "UNAUTHENTICATED" });

  const payload = await request.text();
  try {
    new Webhook(secret).verify(payload, {
      "svix-id": svixId,
      "svix-timestamp": svixTimestamp,
      "svix-signature": svixSignature,
    });
  } catch {
    return json(401, { error: "UNAUTHENTICATED" });
  }

  // Signature is valid; parse the exact bytes that were verified.
  let event: unknown;
  try {
    event = JSON.parse(payload);
  } catch {
    return json(400, { error: "INVALID_INPUT" });
  }
  if (typeof event !== "object" || event === null) return json(400, { error: "INVALID_INPUT" });
  const { type, data } = event as { type?: unknown; data?: ClerkUserData };
  if (typeof type !== "string" || typeof data !== "object" || data === null) {
    return json(400, { error: "INVALID_INPUT" });
  }
  if (type !== "user.created" && type !== "user.updated" && type !== "user.deleted") {
    return json(200, { ok: true, ignored: true });
  }
  if (typeof data.id !== "string" || data.id.length === 0 || data.id.length > 200) {
    return json(400, { error: "INVALID_INPUT" });
  }

  if (type === "user.deleted") {
    await ctx.runMutation(internal.users.removeFromClerk, { clerkId: data.id });
  } else {
    const firstName =
      typeof data.first_name === "string" && data.first_name.trim()
        ? data.first_name
        : typeof data.username === "string"
          ? data.username
          : "";
    await ctx.runMutation(internal.users.upsertFromClerk, {
      clerkId: data.id,
      email: primaryEmail(data),
      firstName,
    });
  }
  return json(200, { ok: true });
});
