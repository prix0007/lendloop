import type { AuthConfig } from "convex/server";

/**
 * Clerk → Convex JWT validation. Clerk JWT template must be named "convex".
 * CLERK_JWT_ISSUER_DOMAIN is set in the Convex deployment env (never committed).
 */
const issuer = process.env.CLERK_JWT_ISSUER_DOMAIN;

export default {
  providers: issuer ? [{ domain: issuer, applicationID: "convex" }] : [],
} satisfies AuthConfig;
