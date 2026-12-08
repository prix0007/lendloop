/** Reads E2E_* configuration. Nothing here has defaults for credentials: suites skip when unset. */

export type Role = "ADMIN" | "LENDER" | "BORROWER" | "JOINER" | "PLATFORM";

export const ROLES: Role[] = ["ADMIN", "LENDER", "BORROWER", "JOINER", "PLATFORM"];

export const TENANT_SLUG = process.env.E2E_TENANT_SLUG ?? "maple-court";

export function credentials(role: Role): { email: string; password: string } | null {
  const email = process.env[`E2E_${role}_EMAIL`];
  const password = process.env[`E2E_${role}_PASSWORD`];
  return email && password ? { email, password } : null;
}

/** First missing role in `needed`, or null when all are configured (used for test.skip messages). */
export function missingCredentials(...needed: Role[]): string | null {
  const missing = needed.filter((r) => !credentials(r)).map((r) => `E2E_${r}_EMAIL/E2E_${r}_PASSWORD`);
  return missing.length ? `missing ${missing.join(", ")}` : null;
}

/** Clerk testing token (see e2e/README.md); optional but avoids bot protection on sign-in. */
export const CLERK_TESTING_TOKEN = process.env.E2E_CLERK_TESTING_TOKEN;
