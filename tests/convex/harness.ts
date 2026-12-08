/**
 * FROZEN SHARED TEST HARNESS (Wave 0). Every backend test builds its instance with makeT() so
 * all components (rate limiter + 4 aggregates) are registered exactly as in convex.config.ts.
 *
 * Identity convention (lib/auth.ts requireUser): users.clerkId === identity.subject.
 * Seed fixtures by inserting rows directly via t.run(ctx => ctx.db.insert(...)), then call
 * functions as a user with asUser(t, user).
 */
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import aggregate from "@convex-dev/aggregate/test";
import rateLimiter from "@convex-dev/rate-limiter/test";
import schema from "../../convex/schema";

export const modules = import.meta.glob(["../../convex/**/*.ts", "../../convex/**/*.js", "!../../convex/**/*.test.ts", "!../../convex/**/*.d.ts"]);

export const AGGREGATES = ["loansByStatus", "activeTools", "membershipsByStatus", "outboxByStatus"] as const;

export function makeT() {
  const t = convexTest(schema, modules);
  rateLimiter.register(t, "rateLimiter");
  for (const name of AGGREGATES) aggregate.register(t, name);
  return t;
}

export type T = ReturnType<typeof makeT>;

export function asUser(t: T, user: { clerkId: string; email: string; firstName: string }) {
  return t.withIdentity({ subject: user.clerkId, email: user.email, givenName: user.firstName });
}
