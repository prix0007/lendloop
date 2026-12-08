import { afterEach, describe, expect, it } from "vitest";
import { internal } from "../../../convex/_generated/api";
import { isOverdue } from "../../../convex/lib/dates";
import { readAppError } from "../../../convex/lib/errors";
import { seedRun, makeT, type T } from "../harness";

const TABLES = [
  "users",
  "tenants",
  "memberships",
  "tools",
  "loans",
  "conversations",
  "conversationParticipants",
  "messages",
  "auditLog",
  "outbox",
] as const;

async function snapshot(t: T) {
  return await seedRun(t, async (ctx) => {
    const out: Record<string, unknown[]> = {};
    for (const table of TABLES) out[table] = await ctx.db.query(table).collect();
    return out;
  });
}

afterEach(() => {
  delete process.env.SEED_ALLOWED;
  delete process.env.SEED_CLERK_MAP;
});

describe("seed.run (task 14.2)", () => {
  it("refuses to run unless SEED_ALLOWED=true, and writes nothing", async () => {
    const t = makeT();
    delete process.env.SEED_ALLOWED;
    const err = await t.mutation(internal.seed.run, {}).catch((e: unknown) => e);
    expect(readAppError(err)?.code).toBe("FORBIDDEN");
    process.env.SEED_ALLOWED = "false";
    expect(readAppError(await t.mutation(internal.seed.run, {}).catch((e: unknown) => e))?.code).toBe("FORBIDDEN");
    expect((await snapshot(t)).users).toHaveLength(0);
  });

  it("creates 2 neighbourhoods, a platform admin, tenant admins, members, tools, loans in every status and chat", async () => {
    const t = makeT();
    process.env.SEED_ALLOWED = "true";
    await t.mutation(internal.seed.run, {});
    const s = (await snapshot(t)) as Record<(typeof TABLES)[number], Array<Record<string, unknown>>>;

    expect(s.tenants).toHaveLength(2);
    expect(s.users.filter((u) => u.platformAdmin)).toHaveLength(1);
    expect(s.memberships.filter((m) => m.role === "admin" && m.status === "active")).toHaveLength(2);
    expect(s.memberships.some((m) => m.status === "pending")).toBe(true);
    expect(s.tools.length).toBeGreaterThanOrEqual(6);

    const statuses = new Set(s.loans.map((l) => l.status));
    for (const status of ["pending", "approved", "declined", "cancelled", "returned"]) expect(statuses.has(status)).toBe(true);
    const today = new Date().toISOString().slice(0, 10);
    expect(s.loans.some((l) => l.status === "approved" && isOverdue({ status: "approved", startDate: l.startDate as string, endDate: l.endDate as string }, today))).toBe(true);

    expect(s.conversations.map((c) => c.kind).sort()).toEqual(expect.arrayContaining(["channel", "loan", "dm"]));
    expect(s.messages.length).toBeGreaterThan(0);
    // No outbound events: seeding must not notify real people through n8n.
    expect(s.outbox).toHaveLength(0);
  });

  it("is idempotent: a second run changes nothing", async () => {
    const t = makeT();
    process.env.SEED_ALLOWED = "true";
    await t.mutation(internal.seed.run, {});
    const first = await snapshot(t);
    await t.mutation(internal.seed.run, {});
    expect(await snapshot(t)).toEqual(first);
  });

  it("uses SEED_CLERK_MAP identities when provided and ignores malformed maps", async () => {
    const t = makeT();
    process.env.SEED_ALLOWED = "true";
    process.env.SEED_CLERK_MAP = JSON.stringify({ maya: { clerkId: "user_real_maya", email: "maya@example.test" } });
    await t.mutation(internal.seed.run, {});
    const users = (await snapshot(t)).users as Array<{ clerkId: string; firstName: string }>;
    expect(users.find((u) => u.firstName === "Maya")?.clerkId).toBe("user_real_maya");
    expect(users.find((u) => u.firstName === "Sam")?.clerkId).toBe("seed_sam");

    const t2 = makeT();
    process.env.SEED_CLERK_MAP = "{not json";
    await t2.mutation(internal.seed.run, {});
    expect((await snapshot(t2)).users).toHaveLength(7);
  });
});
