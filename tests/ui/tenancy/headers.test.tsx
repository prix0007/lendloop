/** Task 10.3: static security headers from next.config.ts (CSP lives in proxy.ts). */
import { describe, expect, it, vi } from "vitest";

vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://happy-animal-123.convex.cloud");
vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", `pk_test_${Buffer.from("fun-cat-1.clerk.accounts.dev$").toString("base64")}`);

describe("next.config security headers", () => {
  it("sets the required headers on every route", async () => {
    const mod = await import("@/next.config");
    const rules = await mod.default.headers!();
    expect(rules[0].source).toBe("/:path*");
    const h = Object.fromEntries(rules[0].headers.map((x) => [x.key, x.value]));
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Referrer-Policy"]).toBeTruthy();
    expect(h["Strict-Transport-Security"]).toMatch(/max-age=\d+/);
    expect(h["Permissions-Policy"]).toContain("camera=()");
    // The CSP moved to proxy.ts (per-request nonce); it must not be duplicated statically here.
    expect(h["Content-Security-Policy"]).toBeUndefined();
  });
});
