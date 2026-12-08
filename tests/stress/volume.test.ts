/// <reference types="vite/client" />
/**
 * Stress (5): one tenant with 3,000 tools, 10,000 loans (all statuses incl. overdue), 300 members and 5,000 chat
 * messages. Runs with convex-test's REAL transaction limits enabled (32k documents scanned, 16 MiB read, ...), so a
 * query that scans too much fails here exactly as it would in Convex. SOC 2 A1.1/A1.2 (capacity).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { seedRun, type T } from "../convex/harness";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { addDays, todayUtc } from "../../convex/lib/dates";
import { createLoanThread, ensureChannel } from "../../convex/lib/helpers";
import { CATEGORIES } from "../../convex/lib/validators";
import { as, makeLimitedT, record, rng, seedPeople, seedTenantRow, timed, type Person } from "./util";

const N_TOOLS = 3000;
const N_LOANS = 10_000;
const N_MEMBERS = 300;
const N_MESSAGES = 5000;
const DAY = 86_400_000;

let t: T;
let tenantId: Id<"tenants">;
let admin: Person;
let members: Person[];
let heavyOwner: Person; // owns the tools targeted by the first 600 loans
let heavyBorrower: Person; // participates in ~150 loan threads
let channelId: Id<"conversations">;
const seedStats: Record<string, number> = {};
const statusTotals: Record<string, number> = { pending: 0, approved: 0, declined: 0, cancelled: 0, returned: 0 };
let overdueTotal = 0;

beforeAll(async () => {
  t = makeLimitedT();
  const rand = rng(42);
  const pick = <X>(xs: X[]) => xs[Math.floor(rand() * xs.length)];
  const s0 = performance.now();
  tenantId = await seedTenantRow(t, "volume");
  [admin] = await seedPeople(t, tenantId, 1, "admin", { admin: true });
  members = await seedPeople(t, tenantId, N_MEMBERS, "m");
  heavyOwner = members[0];
  heavyBorrower = members[1];
  channelId = await seedRun(t, (ctx) => ensureChannel(ctx, tenantId));
  seedStats.usersMs = performance.now() - s0;

  // Tools: first 40 belong to heavyOwner, the rest are spread over the other members.
  const toolIds: Id<"tools">[] = [];
  const toolOwners: Person[] = [];
  const s1 = performance.now();
  for (let i = 0; i < N_TOOLS; i += 100) {
    const ids = await seedRun(t, async (ctx) => {
      const out: Id<"tools">[] = [];
      for (let j = i; j < Math.min(i + 100, N_TOOLS); j++) {
        const owner = j < 40 ? heavyOwner : members[2 + (j % (N_MEMBERS - 2))];
        toolOwners[j] = owner;
        out.push(
          await ctx.db.insert("tools", {
            tenantId,
            ownerId: owner.id,
            name: `Tool ${j}`,
            category: CATEGORIES[j % CATEGORIES.length],
            condition: "good",
            description: "stress listing",
            isActive: true,
            createdAt: Date.now() - j,
            updatedAt: Date.now(),
          }),
        );
      }
      return out;
    });
    toolIds.push(...ids);
  }
  seedStats.toolsMs = performance.now() - s1;

  // Loans.
  const today = todayUtc();
  const now = Date.now();
  const loanIds: Id<"loans">[] = [];
  const loanBorrowers: Person[] = [];
  const s2 = performance.now();
  for (let i = 0; i < N_LOANS; i += 100) {
    const rows = await seedRun(t, async (ctx) => {
      const out: Id<"loans">[] = [];
      for (let j = i; j < Math.min(i + 100, N_LOANS); j++) {
        const toolIdx = j < 600 ? j % 40 : Math.floor(rand() * N_TOOLS);
        const owner = toolOwners[toolIdx];
        // heavyBorrower borrows loans 600..749 (so they have 150 threads); others random.
        const borrower = j >= 600 && j < 750 ? heavyBorrower : pick(members.filter((_, k) => k >= 2 && members[k].id !== owner.id).slice(0, 40));
        const r = rand();
        let status: "pending" | "approved" | "declined" | "cancelled" | "returned";
        if (r < 0.15) status = "pending";
        else if (r < 0.4) status = "approved";
        else if (r < 0.7) status = "returned";
        else if (r < 0.85) status = "declined";
        else status = "cancelled";
        let startDate: string;
        let endDate: string;
        let returnedAt: number | undefined;
        if (status === "approved") {
          const kind = rand();
          if (kind < 0.4) {
            endDate = addDays(today, -1 - Math.floor(rand() * 6)); // overdue
            startDate = addDays(endDate, -3);
            overdueTotal++;
          } else if (kind < 0.7) {
            startDate = addDays(today, -2); // on loan now
            endDate = addDays(today, 3);
          } else {
            startDate = addDays(today, 5 + Math.floor(rand() * 40)); // upcoming
            endDate = addDays(startDate, 3);
          }
        } else {
          startDate = addDays(today, -40 + Math.floor(rand() * 30));
          endDate = addDays(startDate, 3);
          if (status === "returned") returnedAt = now - Math.floor(rand() * 20) * DAY;
        }
        statusTotals[status]++;
        const id = await ctx.db.insert("loans", {
          tenantId,
          toolId: toolIds[toolIdx],
          ownerId: owner.id,
          borrowerId: borrower.id,
          startDate,
          endDate,
          status,
          createdAt: now - Math.floor(rand() * 30 * DAY),
          ...(returnedAt !== undefined ? { returnedAt } : {}),
        });
        loanBorrowers[j] = borrower;
        out.push(id);
      }
      return out;
    });
    loanIds.push(...rows);
  }
  seedStats.loansMs = performance.now() - s2;

  // Chat: 150 loan threads for heavyBorrower (loans 600..749) with 20 messages each = 3,000; channel gets 2,000.
  const s3 = performance.now();
  const convIds: Id<"conversations">[] = [];
  for (let i = 600; i < 750; i += 50) {
    const ids = await seedRun(t, async (ctx) => {
      const out: Id<"conversations">[] = [];
      for (let j = i; j < i + 50; j++) {
        const loan = (await ctx.db.get(loanIds[j]))!;
        out.push(await createLoanThread(ctx, loan));
      }
      return out;
    });
    convIds.push(...ids);
  }
  const insertMessages = async (conversationId: Id<"conversations">, n: number, authors: Id<"users">[], base: number) => {
    await seedRun(t, async (ctx) => {
      for (let k = 0; k < n; k++) {
        await ctx.db.insert("messages", {
          conversationId,
          tenantId,
          authorId: authors[k % authors.length],
          body: `stress message ${k}`,
          createdAt: base + k,
          reported: false,
        });
      }
    });
  };
  const base = now - 3 * DAY;
  for (const c of convIds) await insertMessages(c, 20, [heavyBorrower.id, heavyOwner.id], base);
  for (let k = 0; k < 20; k++) await insertMessages(channelId, 100, members.slice(0, 10).map((m) => m.id), base + k * 100);
  seedStats.chatMs = performance.now() - s3;
  seedStats.total = performance.now() - s0;
}, 900_000);

async function measure<R>(label: string, task: { meta: object }, fn: () => Promise<R>, reps = 5) {
  const times: number[] = [];
  let last!: R;
  for (let i = 0; i < reps; i++) {
    const r = await timed(fn);
    times.push(r.ms);
    last = r.result;
  }
  const sorted = [...times].sort((a, b) => a - b);
  record(task, label, { coldMs: times[0], medianMs: sorted[Math.floor(sorted.length / 2)], maxMs: sorted[sorted.length - 1] });
  return last;
}

describe("volume: 3k tools / 10k loans / 300 members / 5k messages (limits enforced)", () => {
  it("seed shape is as specified", async ({ task }) => {
    const counts = await t.run(async (ctx) => ({
      tools: (await ctx.db.query("tools").collect()).length,
      loans: (await ctx.db.query("loans").collect()).length,
      messages: (await ctx.db.query("messages").collect()).length,
      memberships: (await ctx.db.query("memberships").withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", "active")).collect()).length,
    }));
    expect(counts.tools).toBe(N_TOOLS);
    expect(counts.loans).toBe(N_LOANS);
    expect(counts.messages).toBe(N_MESSAGES);
    expect(counts.memberships).toBe(N_MEMBERS + 1);
    record(task, "seed", { ...seedStats, tools: counts.tools, loans: counts.loans, members: N_MEMBERS, messages: counts.messages, overdueApproved: overdueTotal, ...statusTotals });
  });

  it("dashboard.tenant: counts match seed and the read stays inside Convex limits", async ({ task }) => {
    const d = await measure("dashboard.tenant", task, () => as(t, admin).query(api.dashboard.tenant, { tenantId }));
    expect(d.loans.pending).toBe(statusTotals.pending);
    expect(d.loans.approved).toBe(statusTotals.approved);
    expect(d.loans.returned).toBe(statusTotals.returned);
    expect(d.loans.declined).toBe(statusTotals.declined);
    expect(d.loans.cancelled).toBe(statusTotals.cancelled);
    expect(d.activeMembers).toBe(N_MEMBERS + 1);
    expect(d.activeListings).toBe(N_TOOLS);
    expect(d.overdue).toBe(overdueTotal);
  });

  it("tools.list (member): capped at 500 cards, within limits", async ({ task }) => {
    const cards = await measure("tools.list", task, () => as(t, members[10]).query(api.tools.list, { tenantId }));
    expect(cards.length).toBe(500);
    const cat = await measure("tools.list(category)", task, () => as(t, members[10]).query(api.tools.list, { tenantId, category: "garden" }));
    expect(cat.length).toBeGreaterThan(0);
    expect(cat.length).toBeLessThanOrEqual(500);
  });

  it("loans.listIncoming (owner of 600 loans): capped at 200, within limits", async ({ task }) => {
    const inc = await measure("loans.listIncoming", task, () => as(t, heavyOwner).query(api.loans.listIncoming, { tenantId }));
    expect(inc.pending.length + inc.approved.length + inc.closed.length).toBe(200);
    const mine = await measure("loans.listMyRequests", task, () => as(t, heavyBorrower).query(api.loans.listMyRequests, { tenantId }));
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.length).toBeLessThanOrEqual(100);
  });

  it("admin.listLoans: first page (50) for all/status/overdueOnly, and a full cursor walk of the overdue filter", async ({ task }) => {
    const first = await measure("admin.listLoans(first 50)", task, () =>
      as(t, admin).query(api.admin.listLoans, { tenantId, paginationOpts: { numItems: 50, cursor: null } }),
    );
    expect(first.page).toHaveLength(50);
    expect(first.isDone).toBe(false);
    const byStatus = await measure("admin.listLoans(status=approved, first 50)", task, () =>
      as(t, admin).query(api.admin.listLoans, { tenantId, status: "approved", paginationOpts: { numItems: 50, cursor: null } }),
    );
    expect(byStatus.page.every((l) => l.status === "approved")).toBe(true);
    const overdue = await measure("admin.listLoans(overdueOnly, first 50)", task, () =>
      as(t, admin).query(api.admin.listLoans, { tenantId, overdueOnly: true, paginationOpts: { numItems: 50, cursor: null } }),
    );
    expect(overdue.page.length).toBe(50);
    expect(overdue.page.every((l) => l.overdue)).toBe(true);
    // Walk every page of overdue loans: each page is a separate transaction and must stay inside limits.
    let cursor: string | null = null;
    let seen = 0;
    let pages = 0;
    const walk = await timed(async () => {
      for (;;) {
        const r: { page: unknown[]; isDone: boolean; continueCursor: string } = await as(t, admin).query(api.admin.listLoans, {
          tenantId,
          overdueOnly: true,
          paginationOpts: { numItems: 100, cursor },
        });
        seen += r.page.length;
        pages++;
        if (r.isDone) break;
        cursor = r.continueCursor;
      }
    });
    expect(seen).toBe(overdueTotal);
    record(task, "admin.listLoans(overdueOnly full walk)", { pages, rows: seen, totalMs: walk.ms });
  });

  it("chat.messages (channel, first page) and chat.listConversations (150 loan threads + channel)", async ({ task }) => {
    const page = await measure("chat.messages(first page)", task, () =>
      as(t, members[3]).query(api.chat.messages, { tenantId, conversationId: channelId, paginationOpts: { numItems: 50, cursor: null } }),
    );
    expect(page.page).toHaveLength(50);
    expect(page.isDone).toBe(false);
    const convs = await measure("chat.listConversations(heavy user)", task, () => as(t, heavyBorrower).query(api.chat.listConversations, { tenantId }));
    expect(convs.length).toBe(101); // capped: the 100 newest participations (MAX_CONVERSATIONS) + the channel
    const light = await measure("chat.listConversations(light user)", task, () => as(t, members[200]).query(api.chat.listConversations, { tenantId }));
    expect(light.length).toBeGreaterThanOrEqual(1);
    const unread = await measure("chat.unreadTotal(heavy user)", task, () => as(t, heavyBorrower).query(api.chat.unreadTotal, { tenantId }));
    expect(unread).toBeGreaterThanOrEqual(0);
  });

  /**
   * Worst case for the nav badge: a member in the maximum 200 conversations, each with 170 unread messages from the
   * other party. buildRows scans up to UNREAD_SCAN (300) messages per conversation, so one reactive recompute of
   * chat.unreadTotal / chat.listConversations reads ~34k message docs, past Convex's 32,000-document scan limit.
   */
  // Previously a defect (32k scan limit); fixed in Wave 3 with per-conversation message sequence numbers.
  it("(5b) worst-case unread scan, 200 conversations x 170 unread messages, stays inside the 32k document limit", async ({ task }) => {
    const tid = await seedTenantRow(t, "unread-heavy");
    const [u, v] = await seedPeople(t, tid, 2, "uh");
    const convIds: Id<"conversations">[] = [];
    for (let i = 0; i < 200; i += 50) {
      const ids = await seedRun(t, async (ctx) => {
        const out: Id<"conversations">[] = [];
        for (let j = 0; j < 50; j++) {
          const now = Date.now();
          const toolId = await ctx.db.insert("tools", {
            tenantId: tid,
            ownerId: v.id,
            name: `uh ${i + j}`,
            category: "other",
            condition: "good",
            description: "d",
            isActive: true,
            createdAt: now,
            updatedAt: now,
          });
          const loanId = await ctx.db.insert("loans", {
            tenantId: tid,
            toolId,
            ownerId: v.id,
            borrowerId: u.id,
            startDate: addDays(todayUtc(), 1),
            endDate: addDays(todayUtc(), 2),
            status: "pending",
            createdAt: now,
          });
          out.push(await createLoanThread(ctx, (await ctx.db.get(loanId))!));
        }
        return out;
      });
      convIds.push(...ids);
    }
    const base = Date.now() + 10_000;
    for (const c of convIds) {
      await seedRun(t, async (ctx) => {
        for (let k = 0; k < 170; k++) {
          await ctx.db.insert("messages", { conversationId: c, tenantId: tid, authorId: v.id, body: "x", createdAt: base + k, reported: false });
        }
      });
    }
    const r = await timed(async () => {
      try {
        return { ok: true as const, total: await as(t, u).query(api.chat.unreadTotal, { tenantId: tid }) };
      } catch (e) {
        return { ok: false as const, error: e instanceof Error ? e.message.slice(0, 120) : String(e) };
      }
    });
    record(task, "chat.unreadTotal worst case (200 convs x 170 unread)", { ms: r.ms, ok: r.result.ok, detail: r.result.ok ? r.result.total : r.result.error });
    expect(r.result.ok).toBe(true);
  });
});
