#!/usr/bin/env node
/**
 * Live HTTP load test against a LOCAL Convex backend (docs/STRESS.md, suite B). Node >= 22, no dependencies.
 *
 *   CONVEX_SITE_URL=http://127.0.0.1:3211 STRESS_SECRET=<CONVEX_INBOUND_SECRET of that deployment> \
 *     node scripts/stress/http-load.mjs [--concurrency 50] [--requests 2000]
 *
 * Phases (each prints p50/p95/p99 and status histogram; any failed assertion exits 1):
 *   1. signed GET  /n8n/overdue-loans                  -> all 200
 *   2. unsigned / tampered / stale / wrong-path floods  -> all 401
 *   3. signed POST /n8n/automation-event, N distinct keys -> all 200 "created" (needs a loan id, see STRESS_LOAN_ID)
 *   4. signed POST /n8n/automation-event, ONE duplicate key -> all 200, exactly one "created"
 *   5. mixed soak (25% overdue GET, 25% bad signature, 25% duplicate key, 25% unique key)
 *
 * STRESS_LOAN_ID: an existing loan id (any status). Reminder keys must be `reminder:<loanId>:<YYYY-MM-DD>`; the script
 * generates dates in year 3000+ (a run-specific range) so repeated runs never collide. If STRESS_LOAN_ID is unset the
 * write phases are skipped and only the 401/GET phases run.
 * The secret is never printed.
 */
import { createHmac } from "node:crypto";
import { performance } from "node:perf_hooks";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: { concurrency: { type: "string", default: "50" }, requests: { type: "string", default: "2000" } },
});
const BASE = (process.env.CONVEX_SITE_URL ?? "http://127.0.0.1:3211").replace(/\/+$/, "");
const SECRET = process.env.STRESS_SECRET;
const LOAN_ID = process.env.STRESS_LOAN_ID;
const CONCURRENCY = Math.max(1, Number(values.concurrency));
const TOTAL = Math.max(1, Number(values.requests));

if (!SECRET) {
  console.error("STRESS_SECRET is required (the CONVEX_INBOUND_SECRET of the target deployment).");
  process.exit(2);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE) && process.env.STRESS_ALLOW_REMOTE !== "1") {
  console.error(`Refusing to load-test non-local target ${BASE} (set STRESS_ALLOW_REMOTE=1 to override deliberately).`);
  process.exit(2);
}

const sign = (secret, ts, method, path, body) =>
  "sha256=" + createHmac("sha256", secret).update(`${ts}.${method}.${path}.${body}`).digest("hex");

const OVERDUE = "/n8n/overdue-loans";
const EVENT = "/n8n/automation-event";

/** Build a request spec. kind: ok | unsigned | tampered | stale | otherPath */
function build(method, path, bodyObj, kind = "ok", idemKey) {
  const body = method === "GET" ? "" : JSON.stringify(bodyObj);
  const now = Math.floor(Date.now() / 1000);
  const ts = kind === "stale" ? now - 3600 : now;
  const headers = { "X-LendLoop-Timestamp": String(ts) };
  if (method === "POST") {
    headers["content-type"] = "application/json";
    headers["X-Idempotency-Key"] = idemKey;
  }
  if (kind !== "unsigned") {
    const signedPath = kind === "otherPath" ? "/n8n/workflow-error" : path;
    const signedBody = kind === "tampered" && body ? body.replace('"sent"', '"failed"') : body;
    let sig = sign(SECRET, ts, method, signedPath, signedBody);
    if (kind === "tampered" && !body) sig = sign(SECRET + "x", ts, method, signedPath, signedBody); // GET has no body to alter
    headers["X-LendLoop-Signature"] = sig;
  }
  return { method, url: BASE + path, headers, body: method === "GET" ? undefined : body, expect: kind === "ok" ? 200 : 401 };
}

const runId = Date.now();
let uniqueCounter = 0;
/** Unique valid ISO date per call, in a run-specific window far in the future (year 3000+). */
function uniqueDate() {
  const n = (Math.floor(runId / 1000) % 900) * 2500 + uniqueCounter++; // run-specific window, unique per call
  const d = new Date(Date.UTC(3000, 0, 1) + n * 86_400_000);
  return d.toISOString().slice(0, 10);
}
const eventBody = (key) => ({ idempotencyKey: key, loanId: LOAN_ID, kind: "reminder", status: "sent", channel: "mock" });

function pct(sorted, p) {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0;
}

async function phase(name, count, makeSpec, check) {
  const lat = [];
  const statuses = {};
  const results = [];
  let netErrors = 0;
  let next = 0;
  const started = performance.now();
  async function worker() {
    while (next < count) {
      const i = next++;
      const spec = makeSpec(i);
      const s = performance.now();
      try {
        const res = await fetch(spec.url, { method: spec.method, headers: spec.headers, body: spec.body });
        const text = await res.text();
        lat.push(performance.now() - s);
        statuses[res.status] = (statuses[res.status] ?? 0) + 1;
        let json = null;
        try { json = JSON.parse(text); } catch { /* non-JSON */ }
        results.push({ status: res.status, json, expect: spec.expect, key: spec.idemKey });
      } catch {
        lat.push(performance.now() - s);
        netErrors++;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, count) }, worker));
  const wall = performance.now() - started;
  lat.sort((a, b) => a - b);
  const failures = [];
  if (netErrors) failures.push(`${netErrors} network errors`);
  const wrong = results.filter((r) => r.status !== r.expect).length;
  if (wrong) failures.push(`${wrong} responses with unexpected status`);
  failures.push(...(check ? check(results) : []));
  const line = {
    phase: name,
    requests: count,
    concurrency: Math.min(CONCURRENCY, count),
    wallMs: Math.round(wall),
    rps: Math.round((count / wall) * 1000),
    p50: +pct(lat, 50).toFixed(1),
    p95: +pct(lat, 95).toFixed(1),
    p99: +pct(lat, 99).toFixed(1),
    max: +(lat[lat.length - 1] ?? 0).toFixed(1),
    statuses,
    netErrors,
    result: failures.length ? "FAIL" : "PASS",
  };
  console.log(JSON.stringify(line));
  for (const f of failures) console.log(`  ASSERT FAILED: ${f}`);
  return failures.length === 0;
}

const phases = [];
const part = Math.max(1, Math.floor(TOTAL / 5));

phases.push(await phase("signed GET overdue-loans", part, () => build("GET", OVERDUE, undefined, "ok")));

const bad = ["unsigned", "tampered", "stale", "otherPath"];
phases.push(
  await phase("bad-signature flood (GET+POST)", part, (i) => {
    const kind = bad[i % bad.length];
    if (i % 2) return build("GET", OVERDUE, undefined, kind);
    const key = `reminder:${LOAN_ID ?? "x"}:${uniqueDate()}`;
    return { ...build("POST", EVENT, eventBody(key), kind, key), idemKey: key };
  }),
);

if (LOAN_ID) {
  phases.push(
    await phase(
      "signed POST automation-event, unique keys",
      part,
      () => {
        const key = `reminder:${LOAN_ID}:${uniqueDate()}`;
        return { ...build("POST", EVENT, eventBody(key), "ok", key), idemKey: key };
      },
      (rs) => {
        const created = rs.filter((r) => r.json?.result === "created").length;
        return created === rs.length ? [] : [`expected ${rs.length} created, got ${created}`];
      },
    ),
  );

  const dupKey = `reminder:${LOAN_ID}:${uniqueDate()}`;
  phases.push(
    await phase(
      "signed POST automation-event, ONE duplicate key",
      part,
      () => ({ ...build("POST", EVENT, eventBody(dupKey), "ok", dupKey), idemKey: dupKey }),
      (rs) => {
        const created = rs.filter((r) => r.json?.result === "created").length;
        const dup = rs.filter((r) => r.json?.result === "duplicate").length;
        const f = [];
        if (created !== 1) f.push(`exactly-once violated: ${created} responses said "created" (expected 1)`);
        if (dup !== rs.length - 1) f.push(`expected ${rs.length - 1} duplicates, got ${dup}`);
        return f;
      },
    ),
  );

  const mixDup = `reminder:${LOAN_ID}:${uniqueDate()}`;
  phases.push(
    await phase(
      "mixed soak",
      TOTAL - 4 * part,
      (i) => {
        switch (i % 4) {
          case 0:
            return build("GET", OVERDUE, undefined, "ok");
          case 1:
            return build("POST", EVENT, eventBody(mixDup), bad[i % bad.length], mixDup);
          case 2:
            return { ...build("POST", EVENT, eventBody(mixDup), "ok", mixDup), idemKey: mixDup };
          default: {
            const key = `reminder:${LOAN_ID}:${uniqueDate()}`;
            return { ...build("POST", EVENT, eventBody(key), "ok", key), idemKey: key };
          }
        }
      },
      (rs) => {
        const createdForDup = rs.filter((r) => r.json?.result === "created" && r.key === mixDup).length;
        return createdForDup <= 1 ? [] : [`duplicate key created ${createdForDup} times`];
      },
    ),
  );
} else {
  console.log("STRESS_LOAN_ID not set: write phases (unique/duplicate keys, mixed soak) skipped.");
}

const ok = phases.every(Boolean);
console.log(ok ? "ALL PHASES PASSED" : "SOME PHASES FAILED");
process.exit(ok ? 0 : 1);
