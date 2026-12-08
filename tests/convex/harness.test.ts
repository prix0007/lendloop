/** Wave 0 baseline: the harness loads every module and components; stubs fail loudly. */
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { makeT } from "./harness";

describe("convex-test harness", () => {
  it("inserts through the schema", async () => {
    const t = makeT();
    const id = await t.run((ctx) =>
      ctx.db.insert("tenants", { slug: "elm-street", name: "Elm Street", publicCatalog: true, createdAt: Date.now() }),
    );
    expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({ slug: "elm-street" });
  });

  it("reaches function modules", async () => {
    const t = makeT();
    await expect(t.query(api.tenants.listPublicTools, {})).resolves.toEqual([]);
  });
});
