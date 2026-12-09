/** Spec onboarding-tour: "Tour completion is remembered per user". */
import { describe, expect, it } from "vitest";
import { api } from "../../../convex/_generated/api";
import { asUser } from "../harness";
import { expectCode, makeT, mkUser } from "./helpers";

describe("users.completeTour", () => {
  it("rejects anonymous callers with UNAUTHENTICATED", async () => {
    const t = makeT();
    await expectCode(t.mutation(api.users.completeTour, {}), "UNAUTHENTICATED");
  });

  it("rejects an identity with no user record", async () => {
    const t = makeT();
    await expectCode(
      t.withIdentity({ subject: "clerk_ghost", email: "ghost@example.test" }).mutation(api.users.completeTour, {}),
      "UNAUTHENTICATED",
    );
  });

  it("flips me.tourCompleted and is idempotent (keeps the first completion time)", async () => {
    const t = makeT();
    const maya = await mkUser(t, "maya");
    const as = asUser(t, maya);

    expect((await as.query(api.users.me, {}))?.tourCompleted).toBe(false);

    await as.mutation(api.users.completeTour, {});
    const first = await t.run((ctx) => ctx.db.get(maya.id));
    expect(first?.tourCompletedAt).toBeTypeOf("number");
    expect((await as.query(api.users.me, {}))?.tourCompleted).toBe(true);

    await as.mutation(api.users.completeTour, {});
    const second = await t.run((ctx) => ctx.db.get(maya.id));
    expect(second?.tourCompletedAt).toBe(first?.tourCompletedAt);
  });

  it("only affects the caller", async () => {
    const t = makeT();
    const maya = await mkUser(t, "maya");
    const lee = await mkUser(t, "lee");
    await asUser(t, maya).mutation(api.users.completeTour, {});
    expect((await asUser(t, lee).query(api.users.me, {}))?.tourCompleted).toBe(false);
  });
});
