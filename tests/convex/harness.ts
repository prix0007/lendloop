/**
 * FROZEN SHARED TEST HARNESS (Wave 0). Every backend test builds its instance with makeT() so
 * all components (rate limiter + 4 aggregates) are registered exactly as in convex.config.ts.
 *
 * Identity convention (lib/auth.ts requireUser): users.clerkId === identity.subject.
 * Seed fixtures with seedRun(t, ctx => ctx.db.insert(...)) — NOT raw t.run — so the aggregate
 * triggers (lib/counters.ts) see every row; a raw insert later fails with DELETE_MISSING_KEY when a
 * mutation patches it. Then call functions as a user with asUser(t, user).
 */
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import aggregate from "@convex-dev/aggregate/test";
import rateLimiter from "@convex-dev/rate-limiter/test";
import schema from "../../convex/schema";
import { triggers } from "../../convex/lib/counters";
import type { MutationCtx } from "../../convex/_generated/server";
import type { Id } from "../../convex/_generated/dataModel";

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

/** Like t.run, but with ctx.db wrapped by the aggregate triggers (use for all fixture writes). */
export function seedRun<R>(t: T, fn: (ctx: MutationCtx) => Promise<R>): Promise<R> {
  return t.run((raw) => fn(triggers.wrapDB(raw as unknown as MutationCtx)));
}

/**
 * Seeds the oversight grant a platform admin normally obtains through platform.recordOversight
 * (lib/auth.ts requireMember demands it). Use in fixtures; tests of the grant itself call the mutation.
 */
export function grantOversight(
  t: T,
  userId: Id<"users">,
  tenantId: Id<"tenants">,
  expiresAt = Date.now() + 60 * 60 * 1000,
) {
  return t.run((ctx) => ctx.db.insert("oversightGrants", { userId, tenantId, expiresAt }));
}
