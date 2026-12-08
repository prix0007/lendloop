import { defineConfig } from "vitest/config";
import type { Reporter, TestCase } from "vitest/node";
import { fileURLToPath } from "node:url";

/** Prints the `[STRESS]` measurements that tests attach to their meta (console output is swallowed in edge-runtime). */
class StressReporter implements Reporter {
  onTestCaseResult(testCase: TestCase) {
    const lines = (testCase.meta() as { stress?: string[] }).stress;
    for (const line of lines ?? []) console.log(line);
  }
}

/** Stress suite (docs/STRESS.md). Run: npx vitest run --config vitest.stress.mts */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  test: {
    environment: "edge-runtime",
    include: ["tests/stress/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
    testTimeout: 120000,
    hookTimeout: 120000,
    fileParallelism: false,
    reporters: ["default", new StressReporter()],
  },
});
