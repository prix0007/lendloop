/**
 * Function registry for the RBAC and tenant-isolation matrices (task 14.1).
 *
 * `convex/_generated/api` is an opaque proxy (`anyApi`) and cannot be enumerated, so the matrix is
 * generated from the same source the api object is generated from: every module under convex/
 * (via the harness `modules` glob). Each registered public query/mutation exposes its args
 * validator through `exportArgs()`, from which the matrix synthesises call arguments.
 * A function added later without a POLICY entry fails policy.test.ts, so new surface cannot slip
 * past the matrix.
 */
import { api } from "../../../convex/_generated/api";
import { modules } from "../harness";

/** Modules that register no functions (or are not importable inside convex-test). */
const SKIP_MODULE = /(convex\.config|_generated|\/schema|\/crons|\/http|auth\.config|\/lib\/|\/model\/|\.d\.ts)/;

export type ArgSpec =
  | { type: "id"; tableName: string }
  | { type: "string" | "number" | "boolean" | "null" | "any" | "int64" | "bytes" | "float64" }
  | { type: "literal"; value: unknown }
  | { type: "union"; value: ArgSpec[] }
  | { type: "array"; value: ArgSpec }
  | { type: "object"; value: Record<string, { fieldType: ArgSpec; optional: boolean }> };

export type ArgFields = Record<string, { fieldType: ArgSpec; optional: boolean }>;

export type PublicFn = {
  /** "loans:request" */
  path: string;
  module: string;
  name: string;
  kind: "query" | "mutation";
  args: ArgFields;
  /** Typed loosely on purpose: the matrix is generic over every function. */
  ref: unknown;
};

type Registered = {
  isQuery?: boolean;
  isMutation?: boolean;
  isPublic?: boolean;
  exportArgs?: () => string;
};

export async function listPublicFunctions(): Promise<PublicFn[]> {
  const out: PublicFn[] = [];
  const apiRoot = api as unknown as Record<string, Record<string, unknown>>;
  for (const [file, load] of Object.entries(modules)) {
    if (SKIP_MODULE.test(file)) continue;
    const moduleName = file.replace(/^.*convex\//, "").replace(/\.(ts|js)$/, "");
    if (moduleName.includes("/")) continue;
    const exports = (await load()) as Record<string, Registered>;
    for (const [name, fn] of Object.entries(exports)) {
      if (!fn || !fn.isPublic || (!fn.isQuery && !fn.isMutation) || typeof fn.exportArgs !== "function") continue;
      const parsed = JSON.parse(fn.exportArgs()) as { value: ArgFields };
      out.push({
        path: `${moduleName}:${name}`,
        module: moduleName,
        name,
        kind: fn.isQuery ? "query" : "mutation",
        args: parsed.value,
        ref: apiRoot[moduleName][name],
      });
    }
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
