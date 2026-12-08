/**
 * Tenant-isolation matrix (task 14.1). Every tenant-scoped public function is called with
 * identifiers from a foreign tenant and must answer NOT_FOUND, identically to a non-existent id
 * (specs: tenancy, access-control "Non-disclosure of foreign resources").
 *
 * Runs on every `npm test` (the backend is merged).
 */
import { describe, expect, it } from "vitest";
import { seedRun, makeT } from "../harness";
import { call, show } from "./call";
import { POLICY } from "./policy";
import { listPublicFunctions, type PublicFn } from "./registry";
import { buildWorld, synthArgs, type ActorName, type Scope, type World } from "./world";

// Backend fully merged (Wave 2): the matrix always runs.
const integrated = true;
const fns = await listPublicFunctions();

/** Tenant-scoped functions (member / tenantAdmin tiers, plus adminOrPlatform when given a tenant). */
const scoped = fns.filter(
  (f) => ["member", "tenantAdmin", "adminOrPlatform"].includes(POLICY[f.path]) && f.args.tenantId && f.path !== "tenants:setActiveTenant",
);

/** Caller who passes the role gate in neighbourhood A for the function's tier. */
const callerFor = (fn: PublicFn): ActorName => (POLICY[fn.path] === "member" ? "aMember" : "aAdmin");

const hasForeignIdArgs = (fn: PublicFn) => Object.keys(fn.args).some((k) => k !== "tenantId" && JSON.stringify(fn.args[k].fieldType).includes('"tableName"'));

async function setup() {
  const t = makeT();
  const world = await buildWorld(t);
  return { t, world };
}

const mix = (fn: PublicFn, world: World, tenantScope: Scope, idScope: Scope) =>
  synthArgs(fn.args, world, { tenantScope, idScope, includeOptionalTenant: true });

describe.skipIf(!integrated)("tenant isolation matrix", () => {
  it("covers a meaningful surface", () => {
    expect(scoped.length).toBeGreaterThanOrEqual(35);
  });

  describe.each(scoped.map((f) => [f.path, f] as const))("%s", (_path, fn) => {
    it("foreign tenantId (with the foreign tenant's ids) -> NOT_FOUND", async () => {
      const { t, world } = await setup();
      expect(show(await call(t, world, callerFor(fn), fn, mix(fn, world, "B", "B")))).toBe("NOT_FOUND");
    });

    it("foreign tenantId (with my own tenant's ids) -> NOT_FOUND", async () => {
      const { t, world } = await setup();
      expect(show(await call(t, world, callerFor(fn), fn, mix(fn, world, "B", "A")))).toBe("NOT_FOUND");
    });

    it.skipIf(!hasForeignIdArgs(fn))("own tenantId with a foreign tenant's resource ids -> NOT_FOUND", async () => {
      const { t, world } = await setup();
      expect(show(await call(t, world, callerFor(fn), fn, mix(fn, world, "A", "B")))).toBe("NOT_FOUND");
    });

    it.skipIf(!hasForeignIdArgs(fn))("a foreign id is indistinguishable from a deleted one", async () => {
      const { t, world } = await setup();
      const args = mix(fn, world, "A", "B");
      const foreign = await call(t, world, callerFor(fn), fn, args);
      // Delete B's rows; the same ids now refer to nothing at all.
      await seedRun(t, async (ctx) => {
        const b = world.scopes.B;
        await ctx.db.delete(b.messages);
        await ctx.db.delete(b.conversations);
        await ctx.db.delete(b.outbox);
        await ctx.db.delete(b.invites);
        await ctx.db.delete(b.loans);
        await ctx.db.delete(b.tools);
        await ctx.db.delete(b.memberships);
        await ctx.db.delete(b.users);
      });
      const missing = await call(t, world, callerFor(fn), fn, args);
      expect(show(foreign)).toBe("NOT_FOUND");
      expect(show(missing)).toBe("NOT_FOUND");
      expect(!foreign.ok && !missing.ok && foreign.data).toEqual(!missing.ok && !foreign.ok ? missing.data : null);
    });
  });

  it("platform admin in oversight can reach any tenant (isolation is not a platform-admin barrier)", async () => {
    const { t, world } = await setup();
    const fn = fns.find((f) => f.path === "members:list")!;
    for (const scope of ["A", "B"] as const) {
      const out = await call(t, world, "pAdmin", fn, mix(fn, world, scope, scope));
      expect(show(out), scope).toBe("ok");
    }
  });
});
