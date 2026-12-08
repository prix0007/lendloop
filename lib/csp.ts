/** Content-Security-Policy builder used by proxy.ts (per-request nonce). Edge-safe: no Node APIs. */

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
    const host = atob(key.split("_").slice(2).join("_")).replace(/\$$/, "");
    return /^[a-z0-9.-]+$/i.test(host) ? [`https://${host}`] : [];
  } catch {
    return [];
  }
}

/** A fresh, unguessable nonce (base64 of a random UUID), unique per request. */
export function generateNonce(): string {
  return btoa(crypto.randomUUID());
}

/**
 * Content-Security-Policy with a per-request nonce. Next.js reads the nonce from the request's CSP
 * header and applies it to its own scripts; 'strict-dynamic' lets nonced scripts load their
 * dependencies (Clerk). script-src has no 'unsafe-inline'; 'unsafe-eval' is development-only.
 * Styles keep 'unsafe-inline' (inline style attributes from Next/Tailwind/Base UI). All other
 * sources are allow-listed.
 */
export function buildCsp(nonce: string): string {
  const clerk = ["https://*.clerk.accounts.dev", "https://*.clerk.com", ...clerkFrontendOrigin()];
  const convex = convexOrigins();
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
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
