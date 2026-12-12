/**
 * FROZEN CONTRACT (Wave 0). Rate limits — design D10. Fixed windows, keyed per user.
 * Usage: `const s = await rateLimiter.limit(ctx, "loanRequest", { key: userId });
 *         if (!s.ok) throw rateLimited();`
 */
import { RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";
import { RATE_LIMITS } from "./validators";

export const rateLimiter = new RateLimiter(components.rateLimiter, {
  loanRequest: { kind: "fixed window", rate: RATE_LIMITS.loanRequest.perUser, period: RATE_LIMITS.loanRequest.periodMs },
  chatSend: { kind: "fixed window", rate: RATE_LIMITS.chatSend.perUser, period: RATE_LIMITS.chatSend.periodMs },
  inviteRedeem: {
    kind: "fixed window",
    rate: RATE_LIMITS.inviteRedeem.perUser,
    period: RATE_LIMITS.inviteRedeem.periodMs,
  },
  toolCreate: { kind: "fixed window", rate: RATE_LIMITS.toolCreate.perUser, period: RATE_LIMITS.toolCreate.periodMs },
  tenantRequest: {
    kind: "fixed window",
    rate: RATE_LIMITS.tenantRequest.perUser,
    period: RATE_LIMITS.tenantRequest.periodMs,
  },
});
