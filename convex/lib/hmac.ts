/**
 * FROZEN CONTRACT (Wave 0) — signatures frozen; bodies implemented (task 6.1).
 * Design D7: signature = "sha256=" + hex(HMAC_SHA256(secret, `${ts}.${METHOD}.${path}.${rawBody}`)).
 * Uses crypto.subtle (works in Convex V8 and Node runtimes) and a constant-time compare.
 * Byte-identical to n8n/lib/sign.js for tests/fixtures/hmac-vectors.json.
 */
import { SIGNATURE_WINDOW_SECONDS } from "./contracts";

const encoder = new TextEncoder();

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

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
  let hex = "";
  for (const byte of mac) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

/** Returns the full header value: "sha256=<lowercase hex>". */
export async function sign(secret: string, input: SignInput): Promise<string> {
  return `sha256=${await hmacHex(secret, canonicalString(input))}`;
}

export type VerifyFailure = "missing" | "malformed" | "stale" | "mismatch";
export type VerifyResult = { ok: true } | { ok: false; reason: VerifyFailure };

/**
 * Verifies headers against the request. `nowSeconds` defaults to Date.now()/1000.
 * Rejects: missing headers, non-integer timestamp, |now - ts| > 300, bad prefix/hex, mismatch.
 */
export async function verify(
  secret: string,
  req: {
    timestampHeader: string | null;
    signatureHeader: string | null;
    method: string;
    path: string;
    body: string;
    nowSeconds?: number;
  },
): Promise<VerifyResult> {
  if (!req.timestampHeader || !req.signatureHeader) return { ok: false, reason: "missing" };
  if (!/^\d{1,15}$/.test(req.timestampHeader) || !/^sha256=[0-9a-f]{64}$/.test(req.signatureHeader)) {
    return { ok: false, reason: "malformed" };
  }
  const timestamp = Number(req.timestampHeader);
  const now = req.nowSeconds ?? Date.now() / 1000;
  if (Math.abs(now - timestamp) > SIGNATURE_WINDOW_SECONDS) return { ok: false, reason: "stale" };
  // Fail closed: an unset secret must never validate anything.
  if (!secret) return { ok: false, reason: "mismatch" };
  const expected = await sign(secret, { timestamp, method: req.method, path: req.path, body: req.body });
  return timingSafeEqual(encoder.encode(expected), encoder.encode(req.signatureHeader))
    ? { ok: true }
    : { ok: false, reason: "mismatch" };
}

/** Constant-time equality over equal-length byte arrays (false if lengths differ). */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
