import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/** Origin (https) and websocket origin of the Convex deployment, from the public env var. */
function convexOrigins(): string[] {
  const raw = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!raw) return [];
  try {
    const u = new URL(raw);
    return [u.origin, `${u.protocol === "http:" ? "ws:" : "wss:"}//${u.host}`];
  } catch {
    return [];
  }
}

/** Clerk Frontend API host, decoded from the publishable key (pk_test_<base64(host$)>). */
function clerkFrontendOrigin(): string[] {
  const key = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (!key) return [];
  try {
    const host = Buffer.from(key.split("_").slice(2).join("_"), "base64").toString("utf8").replace(/\$$/, "");
    return /^[a-z0-9.-]+$/i.test(host) ? [`https://${host}`] : [];
  } catch {
    return [];
  }
}

/**
 * Content-Security-Policy. Next.js injects inline bootstrap scripts, so script-src needs
 * 'unsafe-inline' (a nonce would require per-request rendering, which Cache Components avoids);
 * 'unsafe-eval' is dev-only (React/Turbopack refresh). All other sources are allow-listed.
 */
function buildCsp(): string {
  const clerk = ["https://*.clerk.accounts.dev", "https://*.clerk.com", ...clerkFrontendOrigin()];
  const convex = convexOrigins();
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      "'unsafe-inline'",
      ...(isDev ? ["'unsafe-eval'"] : []),
      ...clerk,
      "https://challenges.cloudflare.com",
    ],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https://img.clerk.com", "https://*.clerk.com"],
    "font-src": ["'self'", "data:"],
    "connect-src": [
      "'self'",
      ...convex,
      ...clerk,
      "https://clerk-telemetry.com",
      "https://*.clerk-telemetry.com",
      ...(isDev ? ["ws://localhost:*", "http://localhost:*"] : []),
    ],
    "frame-src": ["'self'", ...clerk, "https://challenges.cloudflare.com"],
    "worker-src": ["'self'", "blob:"],
    "form-action": ["'self'", ...clerk],
    "base-uri": ["'self'"],
    "object-src": ["'none'"],
    "frame-ancestors": ["'none'"],
    ...(isDev ? {} : { "upgrade-insecure-requests": [] }),
  };
  return Object.entries(directives)
    .map(([k, v]) => [k, ...v].join(" "))
    .join("; ");
}

const securityHeaders = [
  { key: "Content-Security-Policy", value: buildCsp() },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
