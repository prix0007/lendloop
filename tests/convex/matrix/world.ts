/**
 * Two-neighbourhood fixture world plus an argument synthesiser for the matrices.
 * Everything is inserted directly (t.run) so it does not depend on any module under test.
 */
import type { Id } from "../../../convex/_generated/dataModel";
import { seedRun, asUser, type T } from "../harness";
import type { ArgFields, ArgSpec } from "./registry";

export type Actor = { clerkId: string; email: string; firstName: string };
export type ActorName =
  | "pAdmin" // platform admin, member of nothing
  | "aAdmin" // admin of A only
  | "aMember" // member of A only (owns toolA)
  | "aMember2" // member of A only (borrower on loanA)
  | "aPending" // pending in A
  | "aRemoved" // removed from A
  | "bAdmin" // admin of B only
  | "bMember" // member of B only (owns toolB)
  | "dual" // admin of A and plain member of B
  | "outsider"; // signed in, no memberships

export type Scope = "A" | "B";
export type Refs = {
  tenants: Id<"tenants">;
  tools: Id<"tools">;
  loans: Id<"loans">;
  conversations: Id<"conversations">;
  messages: Id<"messages">;
  /** A user that is an active member of the scope's tenant (a non-caller, for target args). */
  users: Id<"users">;
  memberships: Id<"memberships">;
  invites: Id<"invites">;
  outbox: Id<"outbox">;
  /** A pending neighbourhood request by the scope's non-caller member (not tenant-scoped). */
  tenantRequests: Id<"tenantRequests">;
};

export type World = {
  actors: Record<ActorName, Actor>;
  userIds: Record<ActorName, Id<"users">>;
  scopes: Record<Scope, Refs>;
};

const ACTOR_NAMES: ActorName[] = [
  "pAdmin",
  "aAdmin",
  "aMember",
  "aMember2",
  "aPending",
  "aRemoved",
  "bAdmin",
  "bMember",
  "dual",
  "outsider",
];

export async function buildWorld(t: T): Promise<World> {
  return await seedRun(t, async (ctx) => {
    const now = Date.now();
    const actors = {} as Record<ActorName, Actor>;
    const userIds = {} as Record<ActorName, Id<"users">>;
    for (const name of ACTOR_NAMES) {
      const actor: Actor = { clerkId: `clerk_${name}`, email: `${name}@matrix.test`, firstName: name };
      actors[name] = actor;
      userIds[name] = await ctx.db.insert("users", { ...actor, platformAdmin: name === "pAdmin", createdAt: now });
    }

    const tenantA = await ctx.db.insert("tenants", { slug: "alpha", name: "Alpha", publicCatalog: true, createdAt: now });
    const tenantB = await ctx.db.insert("tenants", { slug: "bravo", name: "Bravo", publicCatalog: true, createdAt: now });

    // pAdmin has already recorded oversight (platform.recordOversight) for both tenants.
    for (const tid of [tenantA, tenantB]) {
      await ctx.db.insert("oversightGrants", { userId: userIds.pAdmin, tenantId: tid, expiresAt: now + 24 * 60 * 60 * 1000 });
    }

    const member = (
      tenantId: Id<"tenants">,
      name: ActorName,
      role: "admin" | "member",
      status: "active" | "pending" | "removed" = "active",
    ) =>
      ctx.db.insert("memberships", { tenantId, userId: userIds[name], role, trustedLender: false, status, joinedAt: now });

    const mA = {
      aAdmin: await member(tenantA, "aAdmin", "admin"),
      aMember: await member(tenantA, "aMember", "member"),
      aMember2: await member(tenantA, "aMember2", "member"),
      dual: await member(tenantA, "dual", "admin"),
    };
    await member(tenantA, "aPending", "member", "pending");
    await member(tenantA, "aRemoved", "member", "removed");
    const mB = {
      bAdmin: await member(tenantB, "bAdmin", "admin"),
      bMember: await member(tenantB, "bMember", "member"),
      dual: await member(tenantB, "dual", "member"),
    };

    const mkTool = (tenantId: Id<"tenants">, ownerId: Id<"users">, name: string) =>
      ctx.db.insert("tools", {
        tenantId,
        ownerId,
        name,
        category: "hand_tools",
        condition: "good",
        description: "Fixture tool",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
    const toolA = await mkTool(tenantA, userIds.aMember, "Hammer A");
    const toolB = await mkTool(tenantB, userIds.bMember, "Hammer B");

    const mkLoan = (tenantId: Id<"tenants">, toolId: Id<"tools">, ownerId: Id<"users">, borrowerId: Id<"users">) =>
      ctx.db.insert("loans", {
        tenantId,
        toolId,
        ownerId,
        borrowerId,
        startDate: "2099-01-01",
        endDate: "2099-01-05",
        status: "pending",
        createdAt: now,
      });
    const loanA = await mkLoan(tenantA, toolA, userIds.aMember, userIds.aMember2);
    const loanB = await mkLoan(tenantB, toolB, userIds.bMember, userIds.bAdmin);

    const mkConversation = async (
      tenantId: Id<"tenants">,
      loanId: Id<"loans">,
      authorId: Id<"users">,
      participants: Id<"users">[],
    ) => {
      const conversationId = await ctx.db.insert("conversations", {
        tenantId,
        kind: "loan",
        loanId,
        lastMessageAt: now,
        readOnly: false,
        createdAt: now,
      });
      for (const userId of participants) {
        await ctx.db.insert("conversationParticipants", { conversationId, tenantId, userId, lastReadAt: 0 });
      }
      const messageId = await ctx.db.insert("messages", {
        conversationId,
        tenantId,
        authorId,
        body: "fixture message",
        createdAt: now,
        reported: false,
      });
      return { conversationId, messageId };
    };
    const convA = await mkConversation(tenantA, loanA, userIds.aMember, [userIds.aMember, userIds.aMember2]);
    const convB = await mkConversation(tenantB, loanB, userIds.bMember, [userIds.bMember, userIds.bAdmin]);

    const mkInvite = (tenantId: Id<"tenants">, createdBy: Id<"users">, hash: string) =>
      ctx.db.insert("invites", {
        tenantId,
        tokenHash: hash,
        expiresAt: now + 86_400_000,
        uses: 0,
        requiresApproval: false,
        createdBy,
        createdAt: now,
      });
    const inviteA = await mkInvite(tenantA, userIds.aAdmin, "hash_a");
    const inviteB = await mkInvite(tenantB, userIds.bAdmin, "hash_b");

    const mkOutbox = (tenantId: Id<"tenants">, loanId: Id<"loans">, eventId: string) =>
      ctx.db.insert("outbox", {
        tenantId,
        eventId,
        type: "loan.requested",
        loanId,
        payload: {},
        status: "failed",
        attempts: 6,
        nextAttemptAt: now,
        createdAt: now,
      });
    const outboxA = await mkOutbox(tenantA, loanA, "evt_a");
    const outboxB = await mkOutbox(tenantB, loanB, "evt_b");

    const mkRequest = (requesterId: Id<"users">, slug: string) =>
      ctx.db.insert("tenantRequests", { requesterId, name: `Req ${slug}`, slug, status: "pending", createdAt: now });
    const requestA = await mkRequest(userIds.aMember2, "req-a");
    const requestB = await mkRequest(userIds.bMember, "req-b");

    return {
      actors,
      userIds,
      scopes: {
        A: {
          tenants: tenantA,
          tools: toolA,
          loans: loanA,
          conversations: convA.conversationId,
          messages: convA.messageId,
          users: userIds.aMember2,
          memberships: mA.aMember2,
          invites: inviteA,
          outbox: outboxA,
          tenantRequests: requestA,
        },
        B: {
          tenants: tenantB,
          tools: toolB,
          loans: loanB,
          conversations: convB.conversationId,
          messages: convB.messageId,
          users: userIds.bMember,
          memberships: mB.bMember,
          invites: inviteB,
          outbox: outboxB,
          tenantRequests: requestB,
        },
      },
    };
  });
}

export function as(t: T, world: World, name: ActorName) {
  return asUser(t, world.actors[name]);
}

/**
 * Synthesises args from an exported validator. `tenantScope` fills `tenantId`; `idScope` fills every
 * other id arg (so tenantScope A + idScope B = "my tenant, someone else's resource").
 */
export function synthArgs(
  fields: ArgFields,
  world: World,
  opts: { tenantScope: Scope; idScope: Scope; includeOptionalTenant?: boolean },
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, { fieldType, optional }] of Object.entries(fields)) {
    if (optional && !(key === "tenantId" && opts.includeOptionalTenant)) continue;
    out[key] = synth(key, fieldType, world, opts);
  }
  return out;
}

function synth(
  key: string,
  spec: ArgSpec,
  world: World,
  opts: { tenantScope: Scope; idScope: Scope },
): unknown {
  switch (spec.type) {
    case "id": {
      const scope = key === "tenantId" ? opts.tenantScope : opts.idScope;
      const refs = world.scopes[scope] as unknown as Record<string, string>;
      const id = refs[spec.tableName];
      if (!id) throw new Error(`matrix: no fixture for table "${spec.tableName}" (arg "${key}")`);
      return id;
    }
    case "string":
      return key === "slug" ? "alpha" : "x";
    case "number":
    case "float64":
      return 1;
    case "boolean":
      return true;
    case "null":
      return null;
    case "literal":
      return spec.value;
    case "union":
      return synth(key, spec.value[0], world, opts);
    case "array":
      return [];
    case "object": {
      const o: Record<string, unknown> = {};
      for (const [k, f] of Object.entries(spec.value)) {
        if (f.optional) continue;
        o[k] = key === "paginationOpts" && k === "numItems" ? 10 : key === "paginationOpts" && k === "cursor" ? null : synth(k, f.fieldType, world, opts);
      }
      return o;
    }
    default:
      return undefined;
  }
}
