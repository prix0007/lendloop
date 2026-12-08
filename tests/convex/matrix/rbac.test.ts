/**
 * RBAC matrix (task 14.1). Generated from the public function surface x declared POLICY x the
 * fixture actors. Specs: access-control (server-side authentication, membership enforcement,
 * admin-only operations, uniform error contract), role-management (scoped powers, live effect).
 *
 * Guarded: backend modules land in parallel, so this runs only against the merged backend
 * on every `npm test`. policy.test.ts also guards that every function has a declared policy.
 */
import { describe, expect, it } from "vitest";
import { seedRun, makeT } from "../harness";
import { call, passedGate, show } from "./call";
import { POLICY } from "./policy";
import { listPublicFunctions, type PublicFn } from "./registry";
import { buildWorld, synthArgs, type ActorName } from "./world";

// Backend fully merged (Wave 2): the matrix always runs.
const integrated = true;
const fns = await listPublicFunctions();
const byTier = (...tiers: string[]) => fns.filter((f) => tiers.includes(POLICY[f.path]));

/** Actors with no usable membership in A. Tenant-scoped functions must hide A from them. */
const NON_MEMBERS_OF_A: ActorName[] = ["outsider", "aPending", "aRemoved", "bAdmin", "bMember"];

async function setup() {
  const t = makeT();
  const world = await buildWorld(t);
  return { t, world };
}

function argsFor(fn: PublicFn, world: Awaited<ReturnType<typeof setup>>["world"], scope: "A" | "B" = "A") {
  return synthArgs(fn.args, world, { tenantScope: scope, idScope: scope, includeOptionalTenant: true });
}

describe.skipIf(!integrated)("RBAC matrix: authentication", () => {
  const authed = fns.filter((f) => !["anonymous", "optionalAuth"].includes(POLICY[f.path]));

  it.each(authed.map((f) => [f.path, f] as const))("%s rejects an anonymous caller with UNAUTHENTICATED", async (_p, fn) => {
    const { t, world } = await setup();
    const out = await call(t, world, null, fn, argsFor(fn, world));
    expect(show(out)).toBe("UNAUTHENTICATED");
  });

  it("anonymous catalog functions work without identity", async () => {
    const { t, world } = await setup();
    for (const fn of byTier("anonymous")) {
      const out = await call(t, world, null, fn, argsFor(fn, world));
      expect(out.ok, `${fn.path}: ${show(out)}`).toBe(true);
    }
  });

  it("optional-auth functions return null/empty for anonymous callers (no leakage)", async () => {
    const { t, world } = await setup();
    for (const fn of byTier("optionalAuth")) {
      const out = await call(t, world, null, fn, argsFor(fn, world));
      expect(out.ok, `${fn.path}: ${show(out)}`).toBe(true);
      expect(out.ok && out.value, `${fn.path} must not reveal data`).toBeNull();
    }
  });
});

describe.skipIf(!integrated)("RBAC matrix: membership enforcement (member tier)", () => {
  const fnsM = byTier("member").filter((f) => f.args.tenantId && f.path !== "tenants:setActiveTenant");

  it.each(fnsM.map((f) => [f.path, f] as const))("%s hides the neighbourhood from non-members with NOT_FOUND", async (_p, fn) => {
    const { t, world } = await setup();
    for (const who of NON_MEMBERS_OF_A) {
      const out = await call(t, world, who, fn, argsFor(fn, world));
      expect(show(out), `${who} -> ${fn.path}`).toBe("NOT_FOUND");
    }
  });

  it.each(fnsM.map((f) => [f.path, f] as const))("%s lets an active member through the gate", async (_p, fn) => {
    const { t, world } = await setup();
    const out = await call(t, world, "aMember", fn, argsFor(fn, world));
    expect(passedGate(out), `aMember -> ${fn.path}: ${show(out)}`).toBe(true);
  });

  it("setActiveTenant requires an active membership", async () => {
    const { t, world } = await setup();
    const fn = fns.find((f) => f.path === "tenants:setActiveTenant")!;
    for (const who of NON_MEMBERS_OF_A) {
      expect(show(await call(t, world, who, fn, argsFor(fn, world))), who).toBe("NOT_FOUND");
    }
    expect(show(await call(t, world, "aMember", fn, argsFor(fn, world)))).toBe("ok");
  });
});

describe.skipIf(!integrated)("RBAC matrix: admin-only operations (tenantAdmin tier)", () => {
  const fnsA = byTier("tenantAdmin", "adminOrPlatform").filter((f) => f.args.tenantId);

  it.each(fnsA.map((f) => [f.path, f] as const))("%s: members FORBIDDEN, non-members NOT_FOUND, admins pass", async (_p, fn) => {
    const { t, world } = await setup();
    for (const who of NON_MEMBERS_OF_A) {
      expect(show(await call(t, world, who, fn, argsFor(fn, world))), `${who} -> ${fn.path}`).toBe("NOT_FOUND");
    }
    for (const who of ["aMember", "aMember2"] as const) {
      expect(show(await call(t, world, who, fn, argsFor(fn, world))), `${who} -> ${fn.path}`).toBe("FORBIDDEN");
    }
    // Spec role-management "Neighbourhood admin powers are scoped": admin of A, plain member of B.
    expect(show(await call(t, world, "dual", fn, argsFor(fn, world, "B"))), `dual@B -> ${fn.path}`).toBe("FORBIDDEN");
    // Authorised callers get past the gate (the call itself may still be NOT_FOUND/CONFLICT on dummy args).
    for (const who of ["aAdmin", "pAdmin"] as const) {
      const out = await call(t, world, who, fn, argsFor(fn, world));
      expect(passedGate(out), `${who} -> ${fn.path}: ${show(out)}`).toBe(true);
    }
  });

  it.each(byTier("adminOrPlatform").map((f) => [f.path, f] as const))(
    "%s without tenantId is platform-admin only",
    async (_p, fn) => {
      const { t, world } = await setup();
      const args = synthArgs(fn.args, world, { tenantScope: "A", idScope: "A" });
      for (const who of ["aAdmin", "aMember", "outsider"] as const) {
        expect(show(await call(t, world, who, fn, args)), `${who} -> ${fn.path}`).toBe("FORBIDDEN");
      }
      expect(passedGate(await call(t, world, "pAdmin", fn, args))).toBe(true);
    },
  );
});

describe.skipIf(!integrated)("RBAC matrix: platform operations", () => {
  const fnsP = byTier("platform");

  it.each(fnsP.map((f) => [f.path, f] as const))("%s is FORBIDDEN for everyone but a platform admin", async (_p, fn) => {
    const { t, world } = await setup();
    for (const who of ["aAdmin", "bAdmin", "dual", "aMember", "outsider"] as const) {
      expect(show(await call(t, world, who, fn, argsFor(fn, world))), `${who} -> ${fn.path}`).toBe("FORBIDDEN");
    }
    const out = await call(t, world, "pAdmin", fn, argsFor(fn, world));
    expect(passedGate(out), `pAdmin -> ${fn.path}: ${show(out)}`).toBe(true);
  });
});

describe.skipIf(!integrated)("RBAC matrix: identity-only operations", () => {
  it("signed-in users with no membership may call them", async () => {
    const { t, world } = await setup();
    for (const fn of byTier("identity")) {
      const out = await call(t, world, "outsider", fn, argsFor(fn, world));
      expect(passedGate(out), `${fn.path}: ${show(out)}`).toBe(true);
    }
  });
});

describe.skipIf(!integrated)("RBAC matrix: role changes apply to the very next operation", () => {
  const adminProbe = () => fns.find((f) => f.path === "members:list")!;

  it("demoting an admin makes the next admin call FORBIDDEN, promoting restores it", async () => {
    const { t, world } = await setup();
    const fn = adminProbe();
    const args = argsFor(fn, world);
    expect(passedGate(await call(t, world, "aAdmin", fn, args))).toBe(true);

    const membership = await seedRun(t, (ctx) =>
      ctx.db
        .query("memberships")
        .withIndex("by_tenant_user", (q) => q.eq("tenantId", world.scopes.A.tenants).eq("userId", world.userIds.aAdmin))
        .unique(),
    );
    await seedRun(t, (ctx) => ctx.db.patch(membership!._id, { role: "member" }));
    expect(show(await call(t, world, "aAdmin", fn, args))).toBe("FORBIDDEN");

    await seedRun(t, (ctx) => ctx.db.patch(membership!._id, { role: "admin" }));
    expect(passedGate(await call(t, world, "aAdmin", fn, args))).toBe(true);
  });

  it("removing a membership hides the neighbourhood immediately", async () => {
    const { t, world } = await setup();
    const fn = fns.find((f) => f.path === "tools:list")!;
    const args = argsFor(fn, world);
    expect(passedGate(await call(t, world, "aMember", fn, args))).toBe(true);
    const membership = await seedRun(t, (ctx) =>
      ctx.db
        .query("memberships")
        .withIndex("by_tenant_user", (q) => q.eq("tenantId", world.scopes.A.tenants).eq("userId", world.userIds.aMember))
        .unique(),
    );
    await seedRun(t, (ctx) => ctx.db.patch(membership!._id, { status: "removed" }));
    expect(show(await call(t, world, "aMember", fn, args))).toBe("NOT_FOUND");
  });

  it("a user cannot grant themselves any role (self-promotion attempts)", async () => {
    const { t, world } = await setup();
    const setRole = fns.find((f) => f.path === "members:setRole")!;
    const own = await seedRun(t, (ctx) =>
      ctx.db
        .query("memberships")
        .withIndex("by_tenant_user", (q) => q.eq("tenantId", world.scopes.A.tenants).eq("userId", world.userIds.aMember))
        .unique(),
    );
    const args = { tenantId: world.scopes.A.tenants, membershipId: own!._id, role: "admin" };
    expect(show(await call(t, world, "aMember", setRole, args))).toBe("FORBIDDEN");
    const setPlatform = fns.find((f) => f.path === "platform:setPlatformAdmin")!;
    expect(show(await call(t, world, "aMember", setPlatform, { userId: world.userIds.aMember, value: true }))).toBe("FORBIDDEN");
    const user = await seedRun(t, (ctx) => ctx.db.get(world.userIds.aMember));
    expect(user!.platformAdmin).toBe(false);
    expect((await seedRun(t, (ctx) => ctx.db.get(own!._id)))!.role).toBe("member");
  });
});

describe.skipIf(!integrated)("RBAC matrix: uniform error contract", () => {
  it("every denial is a typed AppError whose message leaks no fixture identifiers or emails", async () => {
    const { t, world } = await setup();
    const secrets = [
      ...Object.values(world.actors).flatMap((a) => [a.email, a.clerkId]),
      ...Object.values(world.scopes.B).map(String),
    ];
    for (const fn of fns) {
      if (["anonymous", "optionalAuth"].includes(POLICY[fn.path])) continue;
      for (const who of ["outsider", "aMember"] as const) {
        const out = await call(t, world, who, fn, argsFor(fn, world, "B"));
        if (out.ok) continue;
        expect(out.code, `${who} -> ${fn.path}: ${show(out)}`).not.toBe("UNEXPECTED");
        const text = JSON.stringify(out.data);
        for (const s of secrets) expect(text, `${fn.path} leaks ${s}`).not.toContain(s);
      }
    }
  });
});
