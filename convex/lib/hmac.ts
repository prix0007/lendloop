/**
 * FROZEN CONTRACT (Wave 0) — signatures only. Implemented by agent `integration-backend` (task 6.1).
 * Design D7: signature = "sha256=" + hex(HMAC_SHA256(secret, `${ts}.${METHOD}.${path}.${rawBody}`)).
 * Must use crypto.subtle (works in Convex V8 and Node runtimes) and a constant-time compare.
 * Must produce byte-identical output to n8n/lib/sign.js for tests/fixtures/hmac-vectors.json.
 */
import { notImplemented } from "./errors";

export type SignInput = {
  /** unix seconds, as sent in X-LendLoop-Timestamp */
  timestamp: number;
  /** uppercase HTTP method */
  method: string;
  /** URL pathname only, e.g. "/n8n/overdue-loans" (for outbound: the webhook URL's pathname) */
  path: string;
  /** raw body exactly as sent; "" for GET */
  body: string;
};

export function canonicalString(input: SignInput): string {
  return `${input.timestamp}.${input.method.toUpperCase()}.${input.path}.${input.body}`;
}

/** Returns the full header value: "sha256=<lowercase hex>". */
export async function sign(_secret: string, _input: SignInput): Promise<string> {
  return notImplemented("hmac.sign");
}

export type VerifyFailure = "missing" | "malformed" | "stale" | "mismatch";
export type VerifyResult = { ok: true } | { ok: false; reason: VerifyFailure };

/**
 * Verifies headers against the request. `nowSeconds` defaults to Date.now()/1000.
 * Rejects: missing headers, non-integer timestamp, |now - ts| > 300, bad prefix/hex, mismatch.
 */
export async function verify(
  _secret: string,
  _req: {
    timestampHeader: string | null;
    signatureHeader: string | null;
    method: string;
    path: string;
    body: string;
    nowSeconds?: number;
  },
): Promise<VerifyResult> {
  return notImplemented("hmac.verify");
}

/** Constant-time equality over equal-length byte arrays (false if lengths differ). */
export function timingSafeEqual(_a: Uint8Array, _b: Uint8Array): boolean {
  return notImplemented("hmac.timingSafeEqual");
}
