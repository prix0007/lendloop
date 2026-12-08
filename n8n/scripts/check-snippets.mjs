#!/usr/bin/env node
/**
 * Task 9.6: the signing/verification block inside every workflow Code node must be byte-identical
 * to the block in n8n/lib/sign.js (which is unit-tested against the HMAC vectors).
 * Also rejects hand-rolled crypto in Code nodes, pinned data, active workflows, and credential
 * blocks other than a named SMTP reference.
 */
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extractSnippet } from "./build-workflows.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const snippet = extractSnippet(readFileSync(root + "lib/sign.js", "utf8"));
const REQUIRE_SNIPPET = ["request-notification.json", "overdue-reminders.json", "error-handler.json"];

const errors = [];
const files = readdirSync(root + "workflows").filter((f) => f.endsWith(".json")).sort();
for (const file of files) {
  const wf = JSON.parse(readFileSync(root + "workflows/" + file, "utf8"));
  const where = (n) => `n8n/workflows/${file} node "${n.name}"`;
  let copies = 0;
  for (const n of wf.nodes ?? []) {
    if (n.type === "n8n-nodes-base.code") {
      const js = n.parameters?.jsCode ?? "";
      if (js.includes("// BEGIN lendloop-sign") || js.includes("// END lendloop-sign")) {
        copies++;
        if (!js.includes(snippet)) errors.push(`${where(n)}: signing snippet differs from n8n/lib/sign.js`);
      } else if (file !== "startup-check.json" && /createHmac|timingSafeEqual/.test(js)) {
        errors.push(`${where(n)}: uses crypto signing without the shared snippet`);
      }
    }
    if (n.credentials) {
      for (const [kind, ref] of Object.entries(n.credentials)) {
        const keys = Object.keys(ref ?? {}).sort().join(",");
        if (kind !== "smtp" || keys !== "id,name") errors.push(`${where(n)}: unexpected credentials block "${kind}" (${keys})`);
      }
    }
  }
  if (REQUIRE_SNIPPET.includes(file) && copies === 0) errors.push(`n8n/workflows/${file}: no Code node embeds the signing snippet`);
  if (wf.pinData && Object.keys(wf.pinData).length > 0) errors.push(`n8n/workflows/${file}: pinData must be empty (may contain real data)`);
  if (wf.active !== false) errors.push(`n8n/workflows/${file}: exported workflows must be committed inactive`);
}
for (const f of REQUIRE_SNIPPET) if (!files.includes(f)) errors.push(`missing n8n/workflows/${f}`);

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`snippet check OK (${files.length} workflows)`);
