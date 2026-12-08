/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeT, type T } from "../harness";
import { api } from "../../../convex/_generated/api";
import { internal } from "../../../convex/_generated/api";
import { OUTBOX_BACKOFF_MS, OUTBOX_MAX_ATTEMPTS, OUTBOX_TIMEOUT_MS } from "../../../convex/lib/contracts";
import { verify } from "../../../convex/lib/hmac";
import { IN_SECRET, OUT_SECRET, WEBHOOK_URL, asClerk, clerkOf, enqueue, seedTenant } from "./fixtures";
import type { Id } from "../../../convex/_generated/dataModel";

const row = (t: T, id: Id<"outbox">) => t.run((ctx) => ctx.db.get(id));
const mirror = (t: T, eventId: string) =>
  t.run((ctx) =>
    ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", `delivery:${eventId}`))
      .unique(),
  );
const audits = (t: T, action: string) =>
  t.run(async (ctx) => (await ctx.db.query("auditLog").withIndex("by_at").take(100)).filter((a) => a.action === action));
/** Lets scheduled work run without moving the virtual clock. */
async function until(cond: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 200 && !(await cond()); i++) await vi.advanceTimersByTimeAsync(0);
}
const settle = (t: T) => t.finishAllScheduledFunctions(vi.runAllTimers);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("N8N_WEBHOOK_URL", WEBHOOK_URL);
  vi.stubEnv("N8N_INBOUND_SECRET", OUT_SECRET);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("outbox.deliver", () => {
  it("signs and POSTs the allow-listed payload; 202 marks delivered and mirrors it", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response("accepted", { status: 202 });
    });
    const outboxId = await enqueue(t, s);
    await settle(t);

    expect(calls).toHaveLength(1);
    const { url, init } = calls[0];
    expect(url).toBe(WEBHOOK_URL);
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    const stored = (await row(t, outboxId))!;
    // The wire payload carried the personal data; the stored copy is scrubbed once delivered (C1.1).
    const sent = JSON.parse(init.body as string) as { recipient: { email: string }; actor: { firstName: string } };
    expect(sent.recipient.email).toContain("@");
    expect(sent.actor.firstName).not.toBe("");
    expect(stored.payload).toMatchObject({ eventId: stored.eventId, recipient: { email: "", firstName: "" }, actor: { firstName: "" } });
    expect(JSON.stringify(stored.payload)).not.toContain("@");
    expect(headers["X-Idempotency-Key"]).toBe(stored.eventId);
    // The receiver (n8n) can verify with the outbound secret, and only with it.
    const req = {
      timestampHeader: headers["X-LendLoop-Timestamp"],
      signatureHeader: headers["X-LendLoop-Signature"],
      method: "POST",
      path: "/webhook/lendloop-loan-event",
      body: init.body as string,
    };
    expect(await verify(OUT_SECRET, req)).toEqual({ ok: true });
    expect((await verify(IN_SECRET, req)).ok).toBe(false);
    expect((await verify(OUT_SECRET, { ...req, path: "/n8n/automation-event" })).ok).toBe(false);

    expect(stored.status).toBe("delivered");
    expect(stored.attempts).toBe(1);
    expect((await mirror(t, stored.eventId))!.status).toBe("delivered");
    expect(await audits(t, "outbox.delivered")).toHaveLength(1);
  });

  it("does not resend a delivered row", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const outboxId = await enqueue(t, s);
    await settle(t);
    await t.action(internal.outbox.deliver, { outboxId });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("recovers from a transient outage: first attempt fails, a retry delivers with attempts recorded", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    let n = 0;
    const times: number[] = [];
    vi.stubGlobal("fetch", async () => {
      times.push(Date.now());
      n++;
      if (n <= 2) throw new TypeError("fetch failed to https://n8n.example.test with sam@example.com");
      return new Response(null, { status: 202 });
    });
    const outboxId = await enqueue(t, s);
    await settle(t);

    const final = (await row(t, outboxId))!;
    expect(final.status).toBe("delivered");
    expect(final.attempts).toBe(3);
    expect(final.lastError).toBeUndefined();
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(OUTBOX_BACKOFF_MS[0]);
    expect(times[2] - times[1]).toBeGreaterThanOrEqual(OUTBOX_BACKOFF_MS[1]);
  });

  it("exhausts all retries on the documented schedule, then marks failed with the last error (audited)", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    const times: number[] = [];
    vi.stubGlobal("fetch", async () => {
      times.push(Date.now());
      return new Response("nope sam@example.com", { status: 500 });
    });
    const outboxId = await enqueue(t, s);
    await settle(t);

    expect(times).toHaveLength(OUTBOX_MAX_ATTEMPTS);
    OUTBOX_BACKOFF_MS.forEach((ms, i) => expect(times[i + 1] - times[i]).toBeGreaterThanOrEqual(ms));
    const final = (await row(t, outboxId))!;
    expect(final.status).toBe("failed");
    expect(final.attempts).toBe(OUTBOX_MAX_ATTEMPTS);
    expect(final.lastError).toBe("HTTP 500");
    expect((await mirror(t, final.eventId))!.status).toBe("failed");
    const failedAudit = await audits(t, "outbox.failed");
    expect(failedAudit).toHaveLength(1);
    expect(JSON.stringify(failedAudit[0].metadata)).not.toContain("@");

    // No further attempts once failed.
    await t.action(internal.outbox.deliver, { outboxId });
    expect(times).toHaveLength(OUTBOX_MAX_ATTEMPTS);
  });

  it("aborts a hanging request after the 10 s timeout and schedules a retry", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      (_url: string, init: RequestInit) =>
        new Promise((_res, rej) => {
          signal = init.signal as AbortSignal;
          signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
        }),
    );
    const outboxId = await enqueue(t, s);
    await until(() => signal !== undefined);
    await vi.advanceTimersByTimeAsync(OUTBOX_TIMEOUT_MS - 1);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await until(async () => (await row(t, outboxId))!.attempts === 1);
    const after = (await row(t, outboxId))!;
    expect(signal?.aborted).toBe(true);
    expect(after.status).toBe("pending");
    expect(after.attempts).toBe(1);
    expect(after.lastError).toBe("timeout");
  });

  it("records a failure when the webhook is not configured", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    vi.stubEnv("N8N_WEBHOOK_URL", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const outboxId = await enqueue(t, s);
    await until(async () => (await row(t, outboxId))!.attempts === 1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await row(t, outboxId))!.attempts).toBe(1);
  });
});

describe("outbox.recordResult", () => {
  it("ignores a result for a row that is not pending", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    vi.stubGlobal("fetch", async () => new Response(null, { status: 200 }));
    const outboxId = await enqueue(t, s);
    await settle(t);
    await t.mutation(internal.outbox.recordResult, { outboxId, ok: false, error: "late" });
    const r = (await row(t, outboxId))!;
    expect(r.status).toBe("delivered");
    expect(r.attempts).toBe(1);
  });

  it("redacts and truncates stored errors", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    const outboxId = await enqueue(t, s);
    await t.mutation(internal.outbox.recordResult, { outboxId, ok: false, error: `boom sam@example.com ${"x".repeat(900)}` });
    const r = (await row(t, outboxId))!;
    expect(r.lastError).not.toContain("sam@example.com");
    expect(r.lastError!.length).toBeLessThanOrEqual(500);
  });
});

describe("outbox.sweep", () => {
  it("delivers a pending row stuck 15 minutes past its attempt time, and leaves recent rows alone", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    const fetchMock = vi.fn(async () => new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    // enqueue's own scheduled deliveries stay queued (fake timers); the sweep must act on its own.
    const stuck = await enqueue(t, s);
    const recent = await enqueue(t, s, "loan.returned");
    const now = Date.now();
    await t.run((ctx) => ctx.db.patch(stuck, { nextAttemptAt: now - 15 * 60_000 }));
    await t.run((ctx) => ctx.db.patch(recent, { nextAttemptAt: now - 60_000 }));

    await t.mutation(internal.outbox.sweep, {});
    expect((await row(t, stuck))!.nextAttemptAt).toBeGreaterThanOrEqual(now);
    expect((await row(t, recent))!.nextAttemptAt).toBe(now - 60_000);

    await settle(t);
    expect((await row(t, stuck))!.status).toBe("delivered");
    expect(fetchMock).toHaveBeenCalled();
  });
});

describe("outbox.deliver transport safety (CC6.7)", () => {
  it("refuses a non-https webhook URL: fetch is never called, no URL in lastError", async () => {
    vi.stubEnv("N8N_WEBHOOK_URL", "http://n8n.example.test/webhook/lendloop-loan-event");
    const t = makeT();
    const s = await seedTenant(t);
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const outboxId = await enqueue(t, s);
    await until(async () => (await row(t, outboxId))!.attempts >= 1);
    expect(fetchMock).not.toHaveBeenCalled();
    const r = (await row(t, outboxId))!;
    expect(r.attempts).toBeGreaterThanOrEqual(1);
    expect(r.status).not.toBe("delivered");
    expect(r.lastError).toBe("automation misconfigured");
    expect(r.lastError).not.toContain("n8n.example.test");
  });

  it("refuses an unparseable URL", async () => {
    vi.stubEnv("N8N_WEBHOOK_URL", "not a url");
    const t = makeT();
    const s = await seedTenant(t);
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const outboxId = await enqueue(t, s);
    await until(async () => (await row(t, outboxId))!.attempts >= 1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await row(t, outboxId))!.lastError).toBe("automation misconfigured");
  });

  it("never follows redirects (redirect: error) and a redirect is recorded as a coarse network error", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    const inits: RequestInit[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      inits.push(init);
      throw new TypeError("redirect mode is set to error");
    });
    const outboxId = await enqueue(t, s);
    await until(async () => (await row(t, outboxId))!.attempts >= 1);
    expect(inits[0].redirect).toBe("error");
    expect((await row(t, outboxId))!.lastError).toBe("network error");
  });

  it("http://localhost is accepted only with the explicit dev flag", async () => {
    vi.stubEnv("N8N_WEBHOOK_URL", "http://localhost:5678/webhook/lendloop-loan-event");
    const t = makeT();
    const s = await seedTenant(t);
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const blocked = await enqueue(t, s);
    await until(async () => (await row(t, blocked))!.attempts >= 1);
    expect(fetchMock).not.toHaveBeenCalled();

    vi.stubEnv("ALLOW_INSECURE_AUTOMATION_URL", "1");
    const allowed = await enqueue(t, s);
    await settle(t);
    expect(fetchMock).toHaveBeenCalled();
    expect((await row(t, allowed))!.status).toBe("delivered");
  });

  it("a non-local http host stays refused even with the dev flag", async () => {
    vi.stubEnv("N8N_WEBHOOK_URL", "http://n8n.example.test/webhook/x");
    vi.stubEnv("ALLOW_INSECURE_AUTOMATION_URL", "1");
    const t = makeT();
    const s = await seedTenant(t);
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const outboxId = await enqueue(t, s);
    await until(async () => (await row(t, outboxId))!.attempts >= 1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("outbox retention and erasure", () => {
  it("purgeSettled deletes old delivered rows, keeps recent delivered and failed rows", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    vi.stubGlobal("fetch", async () => new Response(null, { status: 200 }));
    const oldDelivered = await enqueue(t, s);
    const recentDelivered = await enqueue(t, s);
    const failed = await enqueue(t, s);
    await settle(t);
    const day = 24 * 60 * 60 * 1000;
    await t.run(async (ctx) => {
      await ctx.db.patch(oldDelivered, { nextAttemptAt: Date.now() - 31 * day });
      await ctx.db.patch(recentDelivered, { nextAttemptAt: Date.now() - 2 * day });
      await ctx.db.patch(failed, { status: "failed", nextAttemptAt: Date.now() - 90 * day });
    });
    await t.mutation(internal.outbox.purgeSettled, {});
    expect(await row(t, oldDelivered)).toBeNull();
    expect(await row(t, recentDelivered)).not.toBeNull();
    expect(await row(t, failed)).not.toBeNull();
  });

  it("requeue refuses a scrubbed row", async () => {
    const t = makeT();
    const s = await seedTenant(t);
    const outboxId = await enqueue(t, s);
    await t.run((ctx) =>
      ctx.db.patch(outboxId, { status: "failed", payload: { recipient: { email: "", firstName: "" }, actor: { firstName: "" } } }),
    );
    const admin = await clerkOf(t, s.admin);
    await expect(
      asClerk(t, admin).mutation(api.admin.requeueOutbox, { tenantId: s.tenantId, outboxId }),
    ).rejects.toMatchObject({ data: { code: "CONFLICT" } });
  });
});
