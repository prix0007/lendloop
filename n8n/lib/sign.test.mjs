import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const sig = require("./sign.js");

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const own = JSON.parse(readFileSync(here("./vectors.json"), "utf8")).vectors;

describe("n8n/lib/sign.js against n8n/lib/vectors.json (node:crypto reference)", () => {
  for (const v of own) {
    it(`signs: ${v.name}`, () => {
      expect(sig.canonical(v.timestamp, v.method, v.path, v.body)).toBe(v.canonical);
      expect(sig.sign(v.secret, v.timestamp, v.method, v.path, v.body)).toBe(v.signature);
    });
    it(`verifies: ${v.name}`, () => {
      const r = sig.verify(v.secret, {
        timestampHeader: String(v.timestamp), signatureHeader: v.signature,
        method: v.method, path: v.path, body: v.body, nowSeconds: v.timestamp,
      });
      expect(r).toEqual({ ok: true });
    });
  }
});

describe("shared vectors tests/fixtures/hmac-vectors.json (produced by integration-backend)", () => {
  const file = here("../../tests/fixtures/hmac-vectors.json");
  const present = existsSync(file);
  it.skipIf(!present)("reproduces every positive vector it contains", () => {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    const list = Array.isArray(raw) ? raw : (raw.vectors ?? raw.valid ?? []);
    const usable = list.filter((v) => v && typeof v.secret === "string" && typeof v.signature === "string"
      && v.timestamp !== undefined && typeof v.method === "string" && typeof v.path === "string" && typeof v.body === "string");
    expect(usable.length).toBeGreaterThan(0);
    for (const v of usable) {
      expect(sig.sign(v.secret, v.timestamp, v.method, v.path, v.body)).toBe(v.signature);
    }
  });
});

describe("verify() negative cases", () => {
  const v = own[0];
  const base = {
    timestampHeader: String(v.timestamp), signatureHeader: v.signature,
    method: v.method, path: v.path, body: v.body, nowSeconds: v.timestamp,
  };
  it("rejects a tampered body (one byte)", () => {
    expect(sig.verify(v.secret, { ...base, body: v.body.replace("drill", "drilL") })).toEqual({ ok: false, reason: "mismatch" });
  });
  it("rejects endpoint substitution (different path)", () => {
    expect(sig.verify(v.secret, { ...base, path: "/webhook/other" })).toEqual({ ok: false, reason: "mismatch" });
  });
  it("rejects a different method", () => {
    expect(sig.verify(v.secret, { ...base, method: "GET" })).toEqual({ ok: false, reason: "mismatch" });
  });
  it("rejects the wrong-direction secret", () => {
    expect(sig.verify(own[1].secret, base)).toEqual({ ok: false, reason: "mismatch" });
  });
  it("accepts exactly 300s skew in both directions and rejects 301s", () => {
    expect(sig.verify(v.secret, { ...base, nowSeconds: v.timestamp + 300 })).toEqual({ ok: true });
    expect(sig.verify(v.secret, { ...base, nowSeconds: v.timestamp - 300 })).toEqual({ ok: true });
    expect(sig.verify(v.secret, { ...base, nowSeconds: v.timestamp + 301 })).toEqual({ ok: false, reason: "stale" });
    expect(sig.verify(v.secret, { ...base, nowSeconds: v.timestamp - 301 })).toEqual({ ok: false, reason: "stale" });
  });
  it("rejects missing headers", () => {
    expect(sig.verify(v.secret, { ...base, signatureHeader: undefined })).toEqual({ ok: false, reason: "missing" });
    expect(sig.verify(v.secret, { ...base, timestampHeader: undefined })).toEqual({ ok: false, reason: "missing" });
    expect(sig.verify(v.secret, { ...base, signatureHeader: "" })).toEqual({ ok: false, reason: "missing" });
  });
  it("rejects malformed timestamp and signature", () => {
    for (const ts of ["abc", "1.5", "-1", "1e9", " 1767225600"]) {
      expect(sig.verify(v.secret, { ...base, timestampHeader: ts })).toEqual({ ok: false, reason: "malformed" });
    }
    for (const s of ["deadbeef", v.signature.toUpperCase(), v.signature.slice(7), "sha256=" + "g".repeat(64), v.signature + "0"]) {
      expect(sig.verify(v.secret, { ...base, signatureHeader: s })).toEqual({ ok: false, reason: "malformed" });
    }
  });
  it("safeEqual is length-safe and content-correct", () => {
    expect(sig.safeEqual("abc", "abc")).toBe(true);
    expect(sig.safeEqual("abc", "abd")).toBe(false);
    expect(sig.safeEqual("abc", "abcd")).toBe(false);
  });
  it("uses a constant-time comparison routine (source review)", () => {
    const src = readFileSync(here("./sign.js"), "utf8");
    expect(src).toContain("crypto.timingSafeEqual");
    expect(src).not.toMatch(/sig\s*===\s*expected/);
  });
  it("round trips an arbitrary request", () => {
    const body = JSON.stringify({ a: 1 });
    const ts = 1800000000;
    const s = sig.sign("k", ts, "post", "/p", body);
    expect(s).toBe("sha256=" + createHmac("sha256", "k").update(`${ts}.POST./p.${body}`).digest("hex"));
  });
});
