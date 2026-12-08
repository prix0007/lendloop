import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("docs/PRODUCTION.md", () => {
  const doc = readFileSync("docs/PRODUCTION.md", "utf8");
  it("documents accepted MVP limitations", () => {
    expect(doc).toContain("Known limitations (accepted for MVP)");
    for (const k of ["listIncoming", "listMyRequests", "rebuildCounters", "chat.send", "searchUsers", "server clock"]) {
      expect(doc).toContain(k);
    }
  });
});
