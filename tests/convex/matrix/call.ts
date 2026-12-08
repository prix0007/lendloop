import type { FunctionReference } from "convex/server";
import { readAppError, ERROR_CODES, type AppErrorData } from "../../../convex/lib/errors";
import type { T } from "../harness";
import type { PublicFn } from "./registry";
import { as, type ActorName, type World } from "./world";

export type Outcome =
  | { ok: true; value: unknown }
  | { ok: false; code: AppErrorData["code"]; data: AppErrorData }
  | { ok: false; code: "UNEXPECTED"; data: null; message: string };

/** Calls a public function as `who` (null = anonymous) and normalises the result. */
export async function call(
  t: T,
  world: World,
  who: ActorName | null,
  fn: PublicFn,
  args: Record<string, unknown>,
): Promise<Outcome> {
  const client = who ? as(t, world, who) : t;
  try {
    const value =
      fn.kind === "query"
        ? await client.query(fn.ref as FunctionReference<"query">, args)
        : await client.mutation(fn.ref as FunctionReference<"mutation">, args);
    return { ok: true, value };
  } catch (err) {
    const data = readAppError(err);
    if (data && (ERROR_CODES as readonly string[]).includes(data.code)) return { ok: false, code: data.code, data };
    return { ok: false, code: "UNEXPECTED", data: null, message: String(err instanceof Error ? err.message : err) };
  }
}

/** Describes an outcome for assertion messages. */
export function show(o: Outcome): string {
  if (o.ok) return "ok";
  return o.code === "UNEXPECTED" ? `UNEXPECTED(${o.message})` : o.code;
}

/** True when the caller got through the authentication/authorization gates. */
export function passedGate(o: Outcome): boolean {
  return o.ok || (o.code !== "UNAUTHENTICATED" && o.code !== "FORBIDDEN" && o.code !== "UNEXPECTED");
}
