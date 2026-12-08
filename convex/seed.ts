/** Owner: e2e-harness (task 14.2). Dev-only, idempotent. Refuses to run unless SEED_ALLOWED=true. */
import { v } from "convex/values";
import { internalMutation } from "./lib/functions";
import { notImplementedAs } from "./lib/errors";

export const run = internalMutation({
  args: {},
  returns: v.null(),
  handler: async () => notImplementedAs(v.null(), "seed.run"),
});

// Keep `v` referenced for future args without lint noise.
void v;
