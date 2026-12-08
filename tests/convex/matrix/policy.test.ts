/**
 * Always-on guard: the declared POLICY table and the real public surface must match exactly, and
 * the fixture world must provide an argument for every id-typed arg of every public function.
 * (The enforcement matrices live in rbac.test.ts / isolation.test.ts and run in integration.)
 */
import { describe, expect, it } from "vitest";
import { makeT } from "../harness";
import { POLICY } from "./policy";
import { listPublicFunctions } from "./registry";
import { buildWorld, synthArgs } from "./world";

const fns = await listPublicFunctions();

describe("matrix policy coverage", () => {
  it("every public function has a policy entry", () => {
    const missing = fns.map((f) => f.path).filter((p) => !(p in POLICY));
    expect(missing, "add these to tests/convex/matrix/policy.ts").toEqual([]);
  });

  it("the policy table has no stale entries", () => {
    const real = new Set(fns.map((f) => f.path));
    expect(Object.keys(POLICY).filter((p) => !real.has(p))).toEqual([]);
  });

  it("enumerates the expected surface", () => {
    expect(fns.length).toBeGreaterThanOrEqual(55);
    expect(fns.every((f) => f.path.includes(":"))).toBe(true);
  });

  it("every tenant-scoped function takes a tenantId (or is platform/identity level)", () => {
    for (const f of fns) {
      const tier = POLICY[f.path];
      if (tier === "member" || tier === "tenantAdmin") {
        if (f.path === "tenants:setActiveTenant") continue;
        expect(f.args.tenantId, `${f.path} must take tenantId`).toBeDefined();
      }
    }
  });

  it("the fixture world satisfies every id arg of every public function", async () => {
    const world = await buildWorld(makeT());
    for (const f of fns) {
      for (const scope of ["A", "B"] as const) {
        expect(() => synthArgs(f.args, world, { tenantScope: scope, idScope: scope })).not.toThrow();
      }
    }
  });
});
