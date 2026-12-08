#!/usr/bin/env node
/**
 * Wave 0 contract checks (run in CI via `npm run check:contracts`). Fails on:
 *  1. `mutation` / `internalMutation` imported from _generated/server outside convex/lib/functions.ts
 *     (aggregate triggers would be bypassed; design D18).
 *  2. `dangerouslySetInnerHTML` anywhere in app/ or components/ (design D11).
 *  3. With --final (Wave 2 gate): any remaining `notImplemented` stub or <RoutePlaceholder.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const final = process.argv.includes("--final");
const errors = [];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (["node_modules", "_generated", ".next"].includes(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

const serverImport = /import\s*\{([^}]*)\}\s*from\s*["'](?:\.\.?\/)+_generated\/server["']/g;
for (const file of walk(join(root, "convex"))) {
  const rel = relative(root, file);
  if (rel === "convex/lib/functions.ts") continue;
  const src = readFileSync(file, "utf8");
  for (const m of src.matchAll(serverImport)) {
    const names = m[1].split(",").map((s) => s.trim().split(/\s+as\s+/)[0]);
    if (names.some((n) => n === "mutation" || n === "internalMutation")) {
      errors.push(`${rel}: import mutation builders from lib/functions.ts, not _generated/server`);
    }
  }
  if (final && /notImplemented(As)?\(/.test(src) && rel !== "convex/lib/errors.ts") {
    errors.push(`${rel}: stub remains (notImplemented)`);
  }
}

for (const dir of ["app", "components"]) {
  for (const file of walk(join(root, dir))) {
    const rel = relative(root, file);
    const src = readFileSync(file, "utf8");
    if (src.includes("dangerouslySetInnerHTML")) errors.push(`${rel}: dangerouslySetInnerHTML is banned`);
    if (final && src.includes("<RoutePlaceholder")) errors.push(`${rel}: route placeholder remains`);
  }
}

if (errors.length) {
  console.error(`Contract check failed (${errors.length}):\n  ${errors.join("\n  ")}`);
  process.exit(1);
}
console.log(`Contract check passed${final ? " (final)" : ""}.`);
