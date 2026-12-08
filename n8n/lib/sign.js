/**
 * LendLoop HMAC signing (design D7) for n8n Code nodes and Node tests.
 *
 * Signature = "sha256=" + lowercase hex(HMAC_SHA256(secret, `${ts}.${METHOD}.${path}.${rawBody}`)).
 * Window: +-300 seconds. Must match convex/lib/hmac.ts byte for byte.
 *
 * The block between the BEGIN/END markers is pasted VERBATIM into every workflow Code node that
 * signs or verifies. `n8n/scripts/check-snippets.mjs` (CI) fails if any copy drifts.
 * Rules for the block: CommonJS only, no module.exports, no requires besides require('crypto').
 */
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS: this block runs inside n8n Code nodes */

// BEGIN lendloop-sign
const crypto = require('crypto');
const SIGNATURE_WINDOW_SECONDS = 300;

function lendloopCanonical(timestamp, method, path, body) {
  return String(timestamp) + '.' + String(method).toUpperCase() + '.' + path + '.' + body;
}

function lendloopSign(secret, timestamp, method, path, body) {
  const mac = crypto.createHmac('sha256', secret).update(lendloopCanonical(timestamp, method, path, body), 'utf8').digest('hex');
  return 'sha256=' + mac;
}

// Constant-time comparison; never short-circuits on content.
function lendloopSafeEqual(a, b) {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

// req: { timestampHeader, signatureHeader, method, path, body, nowSeconds? }
// Returns { ok: true } or { ok: false, reason: 'missing' | 'malformed' | 'stale' | 'mismatch' }.
function lendloopVerify(secret, req) {
  const ts = req.timestampHeader;
  const sig = req.signatureHeader;
  if (typeof ts !== 'string' || typeof sig !== 'string' || ts === '' || sig === '') return { ok: false, reason: 'missing' };
  if (!/^[0-9]{1,15}$/.test(ts)) return { ok: false, reason: 'malformed' };
  if (!/^sha256=[0-9a-f]{64}$/.test(sig)) return { ok: false, reason: 'malformed' };
  const now = typeof req.nowSeconds === 'number' ? req.nowSeconds : Date.now() / 1000;
  if (Math.abs(now - Number(ts)) > SIGNATURE_WINDOW_SECONDS) return { ok: false, reason: 'stale' };
  const expected = lendloopSign(secret, ts, req.method, req.path, req.body);
  return lendloopSafeEqual(sig, expected) ? { ok: true } : { ok: false, reason: 'mismatch' };
}
// END lendloop-sign

module.exports = {
  SIGNATURE_WINDOW_SECONDS,
  canonical: lendloopCanonical,
  sign: lendloopSign,
  safeEqual: lendloopSafeEqual,
  verify: lendloopVerify,
};
