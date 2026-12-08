/** CC6.6: the CSP carries a per-request nonce and no script 'unsafe-inline'. */
import { describe, expect, it, vi } from "vitest";

vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://happy-animal-123.convex.cloud");
vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", `pk_test_${Buffer.from("fun-cat-1.clerk.accounts.dev$").toString("base64")}`);

describe("buildCsp", () => {
  it("uses the nonce with strict-dynamic and never allows inline scripts", async () => {
    const { buildCsp, generateNonce } = await import("../../lib/csp");
    const nonce = generateNonce();
    const csp = buildCsp(nonce);
    const script = csp.split("; ").find((d) => d.startsWith("script-src "))!;
    expect(script).toContain(`'nonce-${nonce}'`);
    expect(script).toContain("'strict-dynamic'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("https://img.clerk.com");
    expect(csp).toContain("https://clerk-telemetry.com");
    expect(csp).toContain("https://*.clerk.accounts.dev");
    expect(csp).toContain("https://fun-cat-1.clerk.accounts.dev");
    expect(csp).toContain("https://happy-animal-123.convex.cloud");
    expect(csp).toContain("wss://happy-animal-123.convex.cloud");
  });

  it("generates a different nonce on every call", async () => {
    const { generateNonce } = await import("../../lib/csp");
    expect(generateNonce()).not.toBe(generateNonce());
    expect(generateNonce().length).toBeGreaterThan(16);
  });
});
