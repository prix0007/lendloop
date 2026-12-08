/** Shared helpers for the stress suite. Timings are printed as `[STRESS] name: ...` lines (see docs/STRESS.md). */
import { convexTest } from "convex-test";
import aggregate from "@convex-dev/aggregate/test";
import rateLimiter from "@convex-dev/rate-limiter/test";
import schema from "../../convex/schema";
import { AGGREGATES, asUser, modules, type T } from "../convex/harness";
import { triggers } from "../../convex/lib/counters";
import type { Id } from "../../convex/_generated/dataModel";
import { readAppError } from "../../convex/lib/errors";

export type Person = { id: Id<"users">; clerkId: string; email: string; firstName: string };

type Task = { meta: object };

/** Stores a measurement on the test meta; the reporter in vitest.stress.mts prints it (console is swallowed in edge-runtime). */
export function record(task: Task, name: string, data: Record<string, number | string | boolean>) {
  const parts = Object.entries(data).map(([k, v]) => k + "=" + (typeof v === "number" ? Math.round(v * 100) / 100 : v));
  const meta = task.meta as Record<string, unknown>;
  const lines = (meta.stress as string[] | undefined) ?? [];
  lines.push("[STRESS] " + name + ": " + parts.join(" "));
  meta.stress = lines;
}

export async function timed<R>(fn: () => Promise<R>): Promise<{ result: R; ms: number }> {
  const start = performance.now();
  const result = await fn();
  return { result, ms: performance.now() - start };
}

export const as = (t: T, p: Person) => asUser(t, p);

/** Result of a call that may throw an app error: the error code, or "OK". */
export async function codeOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return "OK";
  } catch (e) {
    return readAppError(e)?.code ?? `RAW:${e instanceof Error ? e.message.slice(0, 200) : String(e)}`;
  }
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

/** Deterministic PRNG (mulberry32) so random-operation runs are reproducible. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Insert users + memberships (aggregate-aware, batched). */
export async function seedPeople(
  t: T,
  tenantId: Id<"tenants">,
  count: number,
  prefix: string,
  opts: { admin?: boolean; platformAdmin?: boolean; status?: "active" | "pending" } = {},
): Promise<Person[]> {
  const out: Person[] = [];
  const BATCH = 100;
  for (let i = 0; i < count; i += BATCH) {
    const n = Math.min(BATCH, count - i);
    const batch = await t.run(async (raw) => {
      const ctx = triggers.wrapDB(raw);
      const res: Person[] = [];
      for (let j = 0; j < n; j++) {
        const name = `${prefix}${i + j}`;
        const clerkId = `clerk_${prefix}_${i + j}`;
        const email = `${name}@example.test`;
        const id = await ctx.db.insert("users", {
          clerkId,
          email,
          firstName: name,
          platformAdmin: opts.platformAdmin === true,
          createdAt: Date.now(),
        });
        await ctx.db.insert("memberships", {
          tenantId,
          userId: id,
          role: opts.admin ? "admin" : "member",
          trustedLender: false,
          status: opts.status ?? "active",
          joinedAt: Date.now(),
        });
        res.push({ id, clerkId, email, firstName: name });
      }
      return res;
    });
    out.push(...batch);
  }
  return out;
}

export const seedTenantRow = (t: T, slug: string) =>
  t.run((raw) => triggers.wrapDB(raw).db.insert("tenants", { slug, name: `Tenant ${slug}`, publicCatalog: false, createdAt: Date.now() }));

export const seedToolRow = (t: T, tenantId: Id<"tenants">, ownerId: Id<"users">, name = "Drill") =>
  t.run((raw) =>
    triggers.wrapDB(raw).db.insert("tools", {
      tenantId,
      ownerId,
      name,
      category: "power_tools",
      condition: "good",
      description: "d",
      isActive: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }),
  );

/** Same as harness makeT() but with convex-test's real per-transaction limits (32k docs read, 16 MiB, ...) enforced. */
export function makeLimitedT(): T {
  const t = convexTest({ schema, modules, transactionLimits: true });
  rateLimiter.register(t, "rateLimiter");
  for (const name of AGGREGATES) aggregate.register(t, name);
  return t as unknown as T;
}
