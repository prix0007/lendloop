/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeT, asUser, type T } from "../harness";
import { api } from "../../../convex/_generated/api";
import { outboxByStatus, triggers } from "../../../convex/lib/counters";
import { OUT_SECRET, WEBHOOK_URL, enqueue, seedTenant, type TenantSeed } from "./fixtures";
import type { Id } from "../../../convex/_generated/dataModel";

beforeEach(() => {
  vi.stubEnv("N8N_WEBHOOK_URL", WEBHOOK_URL);
  vi.stubEnv("N8N_INBOUND_SECRET", OUT_SECRET);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const as = async (t: T, userId: Id<"users">) => {
  const u = await t.run(async (ctx) => (await ctx.db.get(userId))!);
  return asUser(t, u);
};
const failRow = (t: T, id: Id<"outbox">) =>
  t.run((raw) => triggers.wrapDB(raw).db.patch(id, { status: "failed", attempts: 6, lastError: "HTTP 500" }));
const failedCount = (t: T, tenantId: Id<"tenants">) =>
  t.run((ctx) =>
    outboxByStatus.count(ctx, { namespace: tenantId, bounds: { lower: { key: "failed", inclusive: true }, upper: { key: "failed", inclusive: true } } }),
  );
const addWorkflowError = (t: T, tenantId: Id<"tenants"> | undefined, key: string, createdAt: number) =>
  t.run((ctx) =>
    ctx.db.insert("automationEvents", { tenantId, idempotencyKey: key, kind: "workflow_error", status: "failed", detail: "boom", createdAt, updatedAt: createdAt }),
  );

async function twoTenants(t: T) {
  const a = await seedTenant(t, { slug: "a", name: "A" });
  const b = await seedTenant(t, { slug: "b", name: "B" });
  const oa = await enqueue(t, a);
  const ob = await enqueue(t, b);
  await failRow(t, oa);
  await failRow(t, ob);
  return { a, b, oa, ob };
}

async function platformAdmin(t: T) {
  const id = await t.run((ctx) =>
    ctx.db.insert("users", { clerkId: "c_platform", email: "p@example.com", firstName: "Pat", platformAdmin: true, createdAt: Date.now() }),
  );
  return as(t, id);
}

describe("admin.listFailedAutomation", () => {
  it("is tenant-scoped for a tenant admin", async () => {
    const t = makeT();
    const { a, b, oa } = await twoTenants(t);
    await addWorkflowError(t, a.tenantId, "n8n-error:1", 10);
    await addWorkflowError(t, b.tenantId, "n8n-error:2", 20);
    await addWorkflowError(t, undefined, "n8n-error:3", 30);
    const res = await (await as(t, a.admin)).query(api.admin.listFailedAutomation, { tenantId: a.tenantId });
    expect(res.failedDeliveries.map((d) => d.outboxId)).toEqual([oa]);
    expect(res.failedDeliveries[0]).toMatchObject({ tenantId: a.tenantId, type: "loan.approved", attempts: 6, lastError: "HTTP 500" });
    expect(res.workflowErrors.map((e) => e.tenantId)).toEqual([a.tenantId]);
  });

  it("rejects non-admin members and outsiders without leaking", async () => {
    const t = makeT();
    const { a, b } = await twoTenants(t);
    await expect((await as(t, a.owner)).query(api.admin.listFailedAutomation, { tenantId: a.tenantId })).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    await expect((await as(t, a.admin)).query(api.admin.listFailedAutomation, { tenantId: b.tenantId })).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    await expect((await as(t, a.admin)).query(api.admin.listFailedAutomation, {})).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    await expect(t.query(api.admin.listFailedAutomation, { tenantId: a.tenantId })).rejects.toMatchObject({ data: { code: "UNAUTHENTICATED" } });
  });

  it("platform admin sees every tenant including tenant-less workflow errors, newest first", async () => {
    const t = makeT();
    const { a, b } = await twoTenants(t);
    await addWorkflowError(t, a.tenantId, "n8n-error:1", 10);
    await addWorkflowError(t, undefined, "n8n-error:3", 30);
    const pa = await platformAdmin(t);
    for (const tid of [a.tenantId, b.tenantId]) await pa.mutation(api.platform.recordOversight, { tenantId: tid });
    const all = await pa.query(api.admin.listFailedAutomation, {});
    expect(new Set(all.failedDeliveries.map((d) => d.tenantId))).toEqual(new Set([a.tenantId, b.tenantId]));
    expect(all.workflowErrors.map((e) => e.createdAt)).toEqual([30, 10]);
    expect(all.workflowErrors[0].tenantId).toBeNull();
    const scoped = await pa.query(api.admin.listFailedAutomation, { tenantId: b.tenantId });
    expect(scoped.failedDeliveries).toHaveLength(1);
  });
});

describe("admin.requeueOutbox", () => {
  async function setup(t: T) {
    const s: TenantSeed = await seedTenant(t);
    const id = await enqueue(t, s);
    await failRow(t, id);
    return { s, id };
  }

  it("resets a failed row, delivers it, audits, and it leaves the failure view and the failed counter", async () => {
    const t = makeT();
    const { s, id } = await setup(t);
    vi.stubGlobal("fetch", async () => new Response(null, { status: 202 }));
    expect(await failedCount(t, s.tenantId)).toBe(1);
    const admin = await as(t, s.admin);
    await admin.mutation(api.admin.requeueOutbox, { tenantId: s.tenantId, outboxId: id });
    const pending = (await t.run((ctx) => ctx.db.get(id)))!;
    expect(pending).toMatchObject({ status: "pending", attempts: 0 });
    expect(pending.lastError).toBeUndefined();
    expect(await failedCount(t, s.tenantId)).toBe(0);

    await t.finishAllScheduledFunctions(() => undefined);
    // The enqueue-time delivery plus the requeue delivery are both queued; whichever runs first wins.
    expect((await t.run((ctx) => ctx.db.get(id)))!.status).toBe("delivered");
    const view = await admin.query(api.admin.listFailedAutomation, { tenantId: s.tenantId });
    expect(view.failedDeliveries).toHaveLength(0);
    const audit = await t.run(async (ctx) => (await ctx.db.query("auditLog").take(100)).filter((a) => a.action === "outbox.requeued"));
    expect(audit).toHaveLength(1);
    expect(audit[0].actorId).toBe(s.admin);
    expect(JSON.stringify(audit[0].metadata)).not.toContain("@");
  });

  it("is NOT_FOUND across tenants, CONFLICT unless failed, FORBIDDEN for members", async () => {
    const t = makeT();
    const { s, id } = await setup(t);
    const other = await seedTenant(t, { slug: "z", name: "Z" });
    await expect((await as(t, other.admin)).mutation(api.admin.requeueOutbox, { tenantId: other.tenantId, outboxId: id })).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    await expect((await as(t, s.owner)).mutation(api.admin.requeueOutbox, { tenantId: s.tenantId, outboxId: id })).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    await t.run((raw) => triggers.wrapDB(raw).db.patch(id, { status: "pending" }));
    await expect((await as(t, s.admin)).mutation(api.admin.requeueOutbox, { tenantId: s.tenantId, outboxId: id })).rejects.toMatchObject({ data: { code: "CONFLICT" } });
  });
});
