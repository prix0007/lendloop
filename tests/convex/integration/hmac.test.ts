import { describe, expect, it } from "vitest";
import vectors from "../../fixtures/hmac-vectors.json";
import { canonicalString, sign, timingSafeEqual, verify } from "../../../convex/lib/hmac";

const secret = "test-secret-alpha";
const otherSecret = "test-secret-beta";
const base = { method: "POST", path: "/n8n/automation-event", body: '{"a":1}' };
const NOW = 1_700_000_000;

async function headers(s = secret, ts = NOW) {
  return {
    timestampHeader: String(ts),
    signatureHeader: await sign(s, { timestamp: ts, ...base }),
  };
}

describe("hmac vectors (shared with n8n/lib/sign.js)", () => {
  for (const [i, vec] of vectors.entries()) {
    it(`vector ${i} signs byte-identically and verifies`, async () => {
      const input = { timestamp: vec.timestamp, method: vec.method, path: vec.path, body: vec.body };
      expect(await sign(vec.secret, input)).toBe(vec.signature);
      const r = await verify(vec.secret, {
        timestampHeader: String(vec.timestamp),
        signatureHeader: vec.signature,
        method: vec.method.toUpperCase(),
        path: vec.path,
        body: vec.body,
        nowSeconds: vec.timestamp,
      });
      expect(r).toEqual({ ok: true });
    });
  }
});

describe("canonicalString", () => {
  it("is ts.METHOD.path.body with an uppercased method", () => {
    expect(canonicalString({ timestamp: 5, method: "get", path: "/x", body: "" })).toBe("5.GET./x.");
  });
});

describe("verify", () => {
  it("accepts a correctly signed current request", async () => {
    expect(await verify(secret, { ...base, ...(await headers()), nowSeconds: NOW })).toEqual({ ok: true });
  });
  it("rejects a tampered body", async () => {
    const r = await verify(secret, { ...base, body: '{"a":2}', ...(await headers()), nowSeconds: NOW });
    expect(r).toEqual({ ok: false, reason: "mismatch" });
  });
  it("rejects endpoint substitution (wrong path)", async () => {
    const r = await verify(secret, { ...base, path: "/n8n/workflow-error", ...(await headers()), nowSeconds: NOW });
    expect(r).toEqual({ ok: false, reason: "mismatch" });
  });
  it("rejects a different method", async () => {
    const r = await verify(secret, { ...base, method: "GET", ...(await headers()), nowSeconds: NOW });
    expect(r).toEqual({ ok: false, reason: "mismatch" });
  });
  it("rejects timestamps 301 s away in either direction, accepts exactly 300", async () => {
    const h = await headers();
    expect(await verify(secret, { ...base, ...h, nowSeconds: NOW + 301 })).toEqual({ ok: false, reason: "stale" });
    expect(await verify(secret, { ...base, ...h, nowSeconds: NOW - 301 })).toEqual({ ok: false, reason: "stale" });
    expect(await verify(secret, { ...base, ...h, nowSeconds: NOW + 300 })).toEqual({ ok: true });
    expect(await verify(secret, { ...base, ...h, nowSeconds: NOW - 300 })).toEqual({ ok: true });
  });
  it("rejects missing headers", async () => {
    const h = await headers();
    expect(await verify(secret, { ...base, ...h, signatureHeader: null, nowSeconds: NOW })).toEqual({
      ok: false,
      reason: "missing",
    });
    expect(await verify(secret, { ...base, ...h, timestampHeader: null, nowSeconds: NOW })).toEqual({
      ok: false,
      reason: "missing",
    });
  });
  it("rejects malformed headers", async () => {
    const h = await headers();
    for (const bad of [
      { timestampHeader: "12.5" },
      { timestampHeader: "abc" },
      { timestampHeader: "-1" },
      { signatureHeader: h.signatureHeader.replace("sha256=", "sha1=") },
      { signatureHeader: h.signatureHeader.toUpperCase() },
      { signatureHeader: h.signatureHeader.slice(0, -2) },
      { signatureHeader: h.signatureHeader.replace("sha256=", "") },
    ]) {
      expect(await verify(secret, { ...base, ...h, ...bad, nowSeconds: NOW })).toEqual({
        ok: false,
        reason: "malformed",
      });
    }
  });
  it("rejects a request signed with the other direction's secret", async () => {
    const r = await verify(secret, { ...base, ...(await headers(otherSecret)), nowSeconds: NOW });
    expect(r).toEqual({ ok: false, reason: "mismatch" });
  });
  it("fails closed with an empty secret", async () => {
    const r = await verify("", { ...base, ...(await headers()), nowSeconds: NOW });
    expect(r.ok).toBe(false);
  });
});

describe("timingSafeEqual", () => {
  it("compares bytes", () => {
    expect(timingSafeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true);
    expect(timingSafeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false);
    expect(timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]))).toBe(false);
    expect(timingSafeEqual(new Uint8Array(), new Uint8Array())).toBe(true);
  });
});
