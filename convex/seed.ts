/**
 * Owner: e2e-harness (task 14.2). Dev-only, idempotent seed.
 *
 * Run (dev deployment only):  npx convex env set SEED_ALLOWED true
 *                             npx convex run seed:run
 * Refuses to run unless SEED_ALLOWED === "true" (never set it on production).
 *
 * Produces 2 neighbourhoods, a platform admin, tenant admins, members (one in both), tools, loans in
 * every status (including overdue) and chat data. Every row is looked up by a natural key before
 * insert, so a second run changes nothing (and writes no audit entry).
 *
 * Identity mapping: seed users get placeholder Clerk ids (`seed_<key>`) and `<key>@seed.lendloop.test`
 * emails. To log in as a seeded persona (Playwright), set SEED_CLERK_MAP on the deployment to JSON
 * like {"maya":{"clerkId":"user_123","email":"maya@example.test"}}: those keys use the real Clerk
 * identity instead. No secrets belong in this map, only test-account identifiers.
 */
import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internalMutation } from "./lib/functions";
import { forbidden } from "./lib/errors";
import { writeAudit } from "./lib/audit";
import { closeLoanThread, createLoanThread, ensureChannel } from "./lib/helpers";

type PersonaKey = "platform" | "maya" | "sam" | "lee" | "noor" | "olga" | "omar";
type Category = "power_tools" | "hand_tools" | "garden" | "kitchen" | "camping" | "cleaning" | "automotive" | "other";
type Condition = "new" | "good" | "fair" | "worn";
type Status = "pending" | "approved" | "declined" | "cancelled" | "returned";

const PERSONAS: Record<PersonaKey, { firstName: string; platformAdmin: boolean }> = {
  platform: { firstName: "Pat", platformAdmin: true },
  maya: { firstName: "Maya", platformAdmin: false },
  sam: { firstName: "Sam", platformAdmin: false },
  lee: { firstName: "Lee", platformAdmin: false },
  noor: { firstName: "Noor", platformAdmin: false },
  olga: { firstName: "Olga", platformAdmin: false },
  omar: { firstName: "Omar", platformAdmin: false },
};

const TENANTS = [
  {
    slug: "maple-court",
    name: "Maple Court",
    members: [
      { key: "maya", role: "admin", status: "active", trusted: true },
      { key: "sam", role: "member", status: "active", trusted: false },
      { key: "lee", role: "member", status: "active", trusted: true },
      { key: "noor", role: "member", status: "pending", trusted: false },
    ],
  },
  {
    slug: "oak-street",
    name: "Oak Street",
    members: [
      { key: "olga", role: "admin", status: "active", trusted: false },
      { key: "omar", role: "member", status: "active", trusted: false },
      { key: "sam", role: "member", status: "active", trusted: false },
    ],
  },
] as const satisfies ReadonlyArray<{
  slug: string;
  name: string;
  members: ReadonlyArray<{ key: PersonaKey; role: "admin" | "member"; status: "active" | "pending"; trusted: boolean }>;
}>;

type ToolSeed = { slug: string; owner: PersonaKey; name: string; category: Category; condition: Condition; description: string };
const TOOLS: ToolSeed[] = [
  { slug: "maple-court", owner: "maya", name: "Cordless drill", category: "power_tools", condition: "good", description: "18V drill with two batteries." },
  { slug: "maple-court", owner: "maya", name: "Extension ladder", category: "hand_tools", condition: "fair", description: "3 m aluminium ladder." },
  { slug: "maple-court", owner: "sam", name: "Hedge trimmer", category: "garden", condition: "good", description: "Electric, 50 cm blade." },
  { slug: "maple-court", owner: "sam", name: "Camping tent", category: "camping", condition: "new", description: "4-person tent." },
  { slug: "maple-court", owner: "lee", name: "Stand mixer", category: "kitchen", condition: "good", description: "Planetary mixer with dough hook." },
  { slug: "maple-court", owner: "lee", name: "Pressure washer", category: "cleaning", condition: "worn", description: "Works, a bit noisy." },
  { slug: "oak-street", owner: "olga", name: "Socket set", category: "automotive", condition: "good", description: "Metric and imperial sockets." },
  { slug: "oak-street", owner: "omar", name: "Lawn mower", category: "garden", condition: "fair", description: "Petrol, self-propelled." },
  { slug: "oak-street", owner: "sam", name: "Tile cutter", category: "power_tools", condition: "good", description: "Wet cutter." },
];

type LoanSeed = { slug: string; tool: string; borrower: PersonaKey; status: Status; startDate: string; endDate: string };
/** Fixed dates keep reruns identical: 2024 loans are always past, 2099 loans always upcoming. */
const LOANS: LoanSeed[] = [
  { slug: "maple-court", tool: "Cordless drill", borrower: "sam", status: "pending", startDate: "2099-03-01", endDate: "2099-03-05" },
  { slug: "maple-court", tool: "Extension ladder", borrower: "lee", status: "approved", startDate: "2099-04-01", endDate: "2099-04-04" },
  { slug: "maple-court", tool: "Hedge trimmer", borrower: "lee", status: "approved", startDate: "2024-01-01", endDate: "2024-01-07" }, // overdue
  { slug: "maple-court", tool: "Camping tent", borrower: "maya", status: "declined", startDate: "2099-05-01", endDate: "2099-05-03" },
  { slug: "maple-court", tool: "Stand mixer", borrower: "sam", status: "cancelled", startDate: "2099-06-01", endDate: "2099-06-02" },
  { slug: "maple-court", tool: "Pressure washer", borrower: "maya", status: "returned", startDate: "2024-02-01", endDate: "2024-02-03" },
  { slug: "oak-street", tool: "Socket set", borrower: "omar", status: "pending", startDate: "2099-03-10", endDate: "2099-03-12" },
  { slug: "oak-street", tool: "Lawn mower", borrower: "olga", status: "returned", startDate: "2024-03-01", endDate: "2024-03-02" },
];

function parseClerkMap(raw: string | undefined): Partial<Record<PersonaKey, { clerkId: string; email: string }>> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: Partial<Record<PersonaKey, { clerkId: string; email: string }>> = {};
    for (const key of Object.keys(PERSONAS) as PersonaKey[]) {
      const entry = (parsed as Record<string, unknown>)[key];
      if (entry && typeof entry === "object") {
        const { clerkId, email } = entry as Record<string, unknown>;
        if (typeof clerkId === "string" && clerkId && typeof email === "string" && email) out[key] = { clerkId, email };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export const run = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (process.env.SEED_ALLOWED !== "true") throw forbidden("Seeding is disabled on this deployment");
    const clerkMap = parseClerkMap(process.env.SEED_CLERK_MAP);
    const created: Record<string, number> = {};
    const bump = (what: string) => {
      created[what] = (created[what] ?? 0) + 1;
    };

    // Users
    const userIds = {} as Record<PersonaKey, Id<"users">>;
    for (const key of Object.keys(PERSONAS) as PersonaKey[]) {
      const identity = clerkMap[key] ?? { clerkId: `seed_${key}`, email: `${key}@seed.lendloop.test` };
      const existing = await ctx.db
        .query("users")
        .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.clerkId))
        .unique();
      if (existing) {
        userIds[key] = existing._id;
        continue;
      }
      userIds[key] = await ctx.db.insert("users", {
        clerkId: identity.clerkId,
        email: identity.email,
        firstName: PERSONAS[key].firstName,
        platformAdmin: PERSONAS[key].platformAdmin,
        createdAt: Date.now(),
      });
      bump("users");
    }

    // Tenants, memberships, channel
    const tenantIds: Record<string, Id<"tenants">> = {};
    for (const tenant of TENANTS) {
      let row = await ctx.db
        .query("tenants")
        .withIndex("by_slug", (q) => q.eq("slug", tenant.slug))
        .unique();
      if (!row) {
        const id = await ctx.db.insert("tenants", { slug: tenant.slug, name: tenant.name, publicCatalog: true, createdAt: Date.now() });
        row = await ctx.db.get(id);
        bump("tenants");
      }
      const tenantId = row!._id;
      tenantIds[tenant.slug] = tenantId;
      for (const m of tenant.members) {
        const existing = await ctx.db
          .query("memberships")
          .withIndex("by_tenant_user", (q) => q.eq("tenantId", tenantId).eq("userId", userIds[m.key]))
          .unique();
        if (existing) continue;
        await ctx.db.insert("memberships", {
          tenantId,
          userId: userIds[m.key],
          role: m.role,
          trustedLender: m.trusted,
          status: m.status,
          joinedAt: Date.now(),
        });
        bump("memberships");
      }
      const hadChannel = await ctx.db
        .query("conversations")
        .withIndex("by_tenant_kind", (q) => q.eq("tenantId", tenantId).eq("kind", "channel"))
        .first();
      await ensureChannel(ctx, tenantId);
      if (!hadChannel) bump("conversations");
    }

    // Tools
    const toolIds: Record<string, Id<"tools">> = {};
    for (const tool of TOOLS) {
      const tenantId = tenantIds[tool.slug];
      const mine = await ctx.db
        .query("tools")
        .withIndex("by_tenant_owner", (q) => q.eq("tenantId", tenantId).eq("ownerId", userIds[tool.owner]))
        .take(50);
      const found = mine.find((t) => t.name === tool.name);
      if (found) {
        toolIds[`${tool.slug}/${tool.name}`] = found._id;
        continue;
      }
      const now = Date.now();
      toolIds[`${tool.slug}/${tool.name}`] = await ctx.db.insert("tools", {
        tenantId,
        ownerId: userIds[tool.owner],
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
      bump("tools");
    }

    // Loans (+ loan threads)
    const loanIds: Id<"loans">[] = [];
    for (const loan of LOANS) {
      const tenantId = tenantIds[loan.slug];
      const toolId = toolIds[`${loan.slug}/${loan.tool}`];
      const tool = (await ctx.db.get(toolId))!;
      const borrowerId = userIds[loan.borrower];
      const existing = await ctx.db
        .query("loans")
        .withIndex("by_tenant_borrower", (q) => q.eq("tenantId", tenantId).eq("borrowerId", borrowerId))
        .take(50);
      const found = existing.find((l) => l.toolId === toolId && l.startDate === loan.startDate);
      if (found) {
        loanIds.push(found._id);
        continue;
      }
      const now = Date.now();
      const id = await ctx.db.insert("loans", {
        tenantId,
        toolId,
        ownerId: tool.ownerId,
        borrowerId,
        startDate: loan.startDate,
        endDate: loan.endDate,
        status: loan.status,
        createdAt: now,
        ...(loan.status !== "pending" ? { decidedAt: now } : {}),
        ...(loan.status === "returned" ? { returnedAt: now } : {}),
      });
      loanIds.push(id);
      bump("loans");
      const inserted = (await ctx.db.get(id))!;
      await createLoanThread(ctx, inserted);
      if (loan.status === "declined" || loan.status === "cancelled" || loan.status === "returned") await closeLoanThread(ctx, id);
    }

    // Chat: one starter message in the channel, each loan thread and one DM per tenant.
    await seedChat(ctx, tenantIds, userIds, bump);

    if (Object.keys(created).length > 0) {
      await writeAudit(ctx, { action: "seed.run", targetType: "tenant", targetId: "seed", metadata: { created } });
    }
    return null;
  },
});

async function seedChat(
  ctx: MutationCtx,
  tenantIds: Record<string, Id<"tenants">>,
  userIds: Record<PersonaKey, Id<"users">>,
  bump: (what: string) => void,
) {
  const addIfEmpty = async (conversationId: Id<"conversations">, tenantId: Id<"tenants">, authorId: Id<"users">, body: string) => {
    const first = await ctx.db
      .query("messages")
      .withIndex("by_conversation_created", (q) => q.eq("conversationId", conversationId))
      .first();
    if (first) return;
    const now = Date.now();
    await ctx.db.insert("messages", { conversationId, tenantId, authorId, body, createdAt: now, reported: false });
    await ctx.db.patch(conversationId, { lastMessageAt: now });
    bump("messages");
  };

  const mapleId = tenantIds["maple-court"];
  const maple = await ctx.db
    .query("conversations")
    .withIndex("by_tenant_kind", (q) => q.eq("tenantId", mapleId).eq("kind", "channel"))
    .first();
  if (maple) await addIfEmpty(maple._id, mapleId, userIds.maya, "Welcome to Maple Court!");

  const oakId = tenantIds["oak-street"];
  const oak = await ctx.db
    .query("conversations")
    .withIndex("by_tenant_kind", (q) => q.eq("tenantId", oakId).eq("kind", "channel"))
    .first();
  if (oak) await addIfEmpty(oak._id, oakId, userIds.olga, "Welcome to Oak Street!");

  for (const tenantId of [mapleId, oakId]) {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId))
      .take(50);
    for (const loan of loans) {
      const thread = await ctx.db
        .query("conversations")
        .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
        .first();
      if (thread) await addIfEmpty(thread._id, tenantId, loan.borrowerId, "Hi! Is this still available for those dates?");
    }
  }

  // DM sam <-> lee in Maple Court.
  const [a, b] = [userIds.sam, userIds.lee].map(String).sort();
  const dmKey = `${a}:${b}`;
  let dm = await ctx.db
    .query("conversations")
    .withIndex("by_tenant_dmKey", (q) => q.eq("tenantId", mapleId).eq("dmKey", dmKey))
    .first();
  if (!dm) {
    const now = Date.now();
    const id = await ctx.db.insert("conversations", { tenantId: mapleId, kind: "dm", dmKey, lastMessageAt: now, readOnly: false, createdAt: now });
    for (const userId of [userIds.sam, userIds.lee]) {
      await ctx.db.insert("conversationParticipants", { conversationId: id, tenantId: mapleId, userId, lastReadAt: 0, readSeq: 0 });
    }
    dm = (await ctx.db.get(id))!;
    bump("conversations");
  }
  await addIfEmpty(dm._id, mapleId, userIds.sam, "Hey Lee, can I borrow your mixer on Saturday?");
}
