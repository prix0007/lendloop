#!/usr/bin/env node
/**
 * Generates n8n/workflows/*.json (importable into n8n 2.x) and embeds the signing block from
 * n8n/lib/sign.js verbatim into every Code node that signs/verifies (task 9.6 keeps them identical).
 *
 *   node n8n/scripts/build-workflows.mjs          # rewrite the JSON files
 *   node n8n/scripts/build-workflows.mjs --check  # exit 1 if the committed files are stale
 *
 * No secret values are ever written: secrets are read at run time via $env.* and SMTP via the
 * n8n credential named "LendLoop SMTP".
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
export const SNIPPET_BEGIN = "// BEGIN lendloop-sign";
export const SNIPPET_END = "// END lendloop-sign";

export function extractSnippet(source) {
  const a = source.indexOf(SNIPPET_BEGIN);
  const b = source.indexOf(SNIPPET_END);
  if (a < 0 || b < a) throw new Error("sign.js is missing its BEGIN/END markers");
  return source.slice(a, b + SNIPPET_END.length);
}

const SNIPPET = extractSnippet(readFileSync(root + "lib/sign.js", "utf8"));

// Paths are the URL pathnames that are signed (design D7). Keep in sync with convex/lib/contracts.ts HTTP_PATHS.
const PATHS = {
  overdueLoans: "/n8n/overdue-loans",
  automationEvent: "/n8n/automation-event",
  workflowError: "/n8n/workflow-error",
  loanEventWebhook: "/webhook/lendloop-loan-event",
};
const ERROR_WORKFLOW_ID = "lendloop-error-handler";

const REDACT = [
  "function lendloopRedact(input, max) {",
  "  let s = String(input === undefined || input === null ? '' : input);",
  "  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}/g, '[email]');",
  "  s = s.replace(/Bearer\\s+\\S+/gi, 'Bearer [redacted]');",
  "  s = s.replace(/sha256=[0-9a-f]{16,}/gi, '[redacted]');",
  "  s = s.replace(/[A-Za-z0-9_\\-+/=]{24,}/g, '[redacted]');",
  "  return s.replace(/\\s+/g, ' ').trim().slice(0, max);",
  "}",
].join("\n");

const SIGN_HELPERS = [
  "function lendloopSignedRequest(secret, method, path, bodyString) {",
  "  const timestamp = Math.floor(Date.now() / 1000);",
  "  return { timestamp: String(timestamp), signature: lendloopSign(secret, timestamp, method, path, bodyString) };",
  "}",
].join("\n");

const code = (...parts) => parts.join("\n");
const withSnippet = (body, extra = "") => code(SNIPPET, "", extra, body);

let seq = 0;
const nid = (slug) => "lendloop-" + slug;
const node = (name, type, typeVersion, position, parameters, extra = {}) => ({
  parameters,
  id: nid(name.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + ++seq),
  name,
  type,
  typeVersion,
  position,
  ...extra,
});
const RETRY = { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 };
const codeNode = (name, pos, mode, jsCode) =>
  node(name, "n8n-nodes-base.code", 2, pos, { mode, language: "javaScript", jsCode });

const stringIf = (left, right) => ({
  conditions: {
    options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
    conditions: [{ id: "c1", leftValue: left, rightValue: right, operator: { type: "string", operation: "equals" } }],
    combinator: "and",
  },
  options: {},
});

const signedPost = (name, pos, extraRetry = RETRY) =>
  node(
    name,
    "n8n-nodes-base.httpRequest",
    4.2,
    pos,
    {
      method: "POST",
      url: "={{ $json.url }}",
      sendHeaders: true,
      headerParameters: {
        parameters: [
          { name: "X-LendLoop-Timestamp", value: "={{ $json.timestamp }}" },
          { name: "X-LendLoop-Signature", value: "={{ $json.signature }}" },
          { name: "X-Idempotency-Key", value: "={{ $json.idempotencyKey }}" },
        ],
      },
      sendBody: true,
      contentType: "raw",
      rawContentType: "application/json",
      body: "={{ $json.rawBody }}",
      options: { timeout: 10000 },
    },
    extraRetry,
  );

const setText = (name, pos, subject, text) =>
  node(name, "n8n-nodes-base.set", 3.4, pos, {
    mode: "manual",
    includeOtherFields: true,
    assignments: {
      assignments: [
        { id: "a1", name: "subject", value: subject, type: "string" },
        { id: "a2", name: "text", value: text, type: "string" },
      ],
    },
    options: {},
  });

const emailNode = (pos, to) =>
  node(
    "Send email",
    "n8n-nodes-base.emailSend",
    2.1,
    pos,
    {
      fromEmail: "={{ $env.SMTP_FROM }}",
      toEmail: to,
      subject: "={{ $json.subject }}",
      emailFormat: "text",
      text: "={{ $json.text }}",
      options: {},
    },
    { credentials: { smtp: { id: "lendloop-smtp", name: "LendLoop SMTP" } }, onError: "continueErrorOutput", ...RETRY },
  );

const MOCK_COMMON = [
  "// Mock channel: a logged message (default). Active when SMTP_ENABLED is not 'true'.",
  "console.log('[lendloop] notification ' + JSON.stringify({ channel: 'mock', to: TO, subject: $json.subject, text: $json.text }));",
  "return { json: { ...$json, channel: 'mock', logged: true } };",
];

// ---------------------------------------------------------------------------------------------
// request-notification
// ---------------------------------------------------------------------------------------------
function requestNotification() {
  seq = 0;
  const verify = withSnippet(
    code(
      "const item = $input.first();",
      "const headers = item.json.headers || {};",
      "let raw = '';",
      "try {",
      "  raw = (await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8');",
      "} catch (e) {",
      "  const b = item.binary && item.binary.data;",
      "  raw = b && typeof b.data === 'string' ? Buffer.from(b.data, 'base64').toString('utf8') : '';",
      "}",
      "const secret = $env.N8N_INBOUND_SECRET;",
      "const check = secret",
      "  ? lendloopVerify(secret, {",
      "      timestampHeader: headers['x-lendloop-timestamp'],",
      "      signatureHeader: headers['x-lendloop-signature'],",
      "      method: 'POST',",
      `      path: '${PATHS.loanEventWebhook}',`,
      "      body: raw,",
      "    })",
      "  : { ok: false, reason: 'missing' };",
      "// Never echo the reason to the caller; it only tells an attacker what to fix.",
      "if (!check.ok) return [{ json: { ok: false, status: 401 } }];",
      "",
      "const TYPES = ['loan.requested', 'loan.approved', 'loan.declined', 'loan.cancelled', 'loan.returned'];",
      "const isStr = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;",
      "let p;",
      "try { p = JSON.parse(raw); } catch (e) { return [{ json: { ok: false, status: 400 } }]; }",
      "const valid = p && isStr(p.eventId, 100) && TYPES.includes(p.type) && isStr(p.occurredAt, 40)",
      "  && p.loan && isStr(p.loan.id, 100) && isStr(p.loan.startDate, 10) && isStr(p.loan.endDate, 10)",
      "  && p.tool && isStr(p.tool.name, 200) && p.neighbourhood && isStr(p.neighbourhood.name, 200)",
      "  && p.recipient && isStr(p.recipient.email, 320) && isStr(p.recipient.firstName, 200)",
      "  && p.actor && isStr(p.actor.firstName, 200);",
      "if (!valid) return [{ json: { ok: false, status: 400 } }];",
      "// Allow-list copy: any extra field in the body is dropped (data minimisation).",
      "const event = {",
      "  eventId: p.eventId, type: p.type, occurredAt: p.occurredAt,",
      "  loan: { id: p.loan.id, startDate: p.loan.startDate, endDate: p.loan.endDate },",
      "  tool: { name: p.tool.name }, neighbourhood: { name: p.neighbourhood.name },",
      "  recipient: { email: p.recipient.email, firstName: p.recipient.firstName },",
      "  actor: { firstName: p.actor.firstName },",
      "};",
      "return [{ json: { ok: true, status: 202, event } }];",
    ),
  );

  const buildWriteBack = withSnippet(
    code(
      "const secret = $env.CONVEX_INBOUND_SECRET;",
      "const site = $env.CONVEX_SITE_URL;",
      "if (!secret || !site) throw new Error('CONVEX_INBOUND_SECRET and CONVEX_SITE_URL must be set');",
      "const event = $('Verify signature').first().json.event;",
      "const failed = Boolean($json.error);",
      "const channel = $env.SMTP_ENABLED === 'true' ? 'email' : 'mock';",
      "const body = {",
      "  idempotencyKey: 'notify:' + event.eventId,",
      "  loanId: event.loan.id,",
      "  kind: 'notification',",
      "  status: failed ? 'failed' : 'sent',",
      "  channel,",
      "};",
      "if (failed) body.detail = lendloopRedact(($json.error && ($json.error.message || $json.error)) || 'send failed', 200);",
      "const rawBody = JSON.stringify(body);",
      `const path = '${PATHS.automationEvent}';`,
      "const s = lendloopSignedRequest(secret, 'POST', path, rawBody);",
      "return { json: { url: site.replace(/\\/+$/, '') + path, rawBody, idempotencyKey: body.idempotencyKey, timestamp: s.timestamp, signature: s.signature } };",
    ),
    code(REDACT, "", SIGN_HELPERS, ""),
  );

  const T = (n) => "$json.event." + n;
  const types = [
    ["loan.requested", "New request for your " + "{{ " + T("tool.name") + " }}", `Hi {{ ${T("recipient.firstName")} }}, {{ ${T("actor.firstName")} }} would like to borrow your {{ ${T("tool.name")} }} in {{ ${T("neighbourhood.name")} }} from {{ ${T("loan.startDate")} }} to {{ ${T("loan.endDate")} }}. Open LendLoop to approve or decline.`],
    ["loan.approved", "Your request for {{ " + T("tool.name") + " }} was approved", `Hi {{ ${T("recipient.firstName")} }}, {{ ${T("actor.firstName")} }} approved your request to borrow the {{ ${T("tool.name")} }} in {{ ${T("neighbourhood.name")} }} from {{ ${T("loan.startDate")} }} to {{ ${T("loan.endDate")} }}.`],
    ["loan.declined", "Your request for {{ " + T("tool.name") + " }} was declined", `Hi {{ ${T("recipient.firstName")} }}, {{ ${T("actor.firstName")} }} declined your request to borrow the {{ ${T("tool.name")} }} in {{ ${T("neighbourhood.name")} }} (planned {{ ${T("loan.startDate")} }} to {{ ${T("loan.endDate")} }}).`],
    ["loan.cancelled", "Request for {{ " + T("tool.name") + " }} was cancelled", `Hi {{ ${T("recipient.firstName")} }}, {{ ${T("actor.firstName")} }} cancelled the request to borrow your {{ ${T("tool.name")} }} in {{ ${T("neighbourhood.name")} }} ({{ ${T("loan.startDate")} }} to {{ ${T("loan.endDate")} }}).`],
    ["loan.returned", "{{ " + T("tool.name") + " }} was returned", `Hi {{ ${T("recipient.firstName")} }}, the {{ ${T("tool.name")} }} you borrowed in {{ ${T("neighbourhood.name")} }} ({{ ${T("loan.startDate")} }} to {{ ${T("loan.endDate")} }}) was marked as returned by {{ ${T("actor.firstName")} }}.`],
  ];

  const webhook = node("Loan event webhook", "n8n-nodes-base.webhook", 2, [0, 300], {
    httpMethod: "POST",
    path: "lendloop-loan-event",
    responseMode: "responseNode",
    options: { rawBody: true },
  }, { webhookId: "lendloop-loan-event" });
  const verifyNode = codeNode("Verify signature", [220, 300], "runOnceForAllItems", verify);
  const respond = node("Respond", "n8n-nodes-base.respondToWebhook", 1.1, [440, 300], {
    respondWith: "json",
    responseBody: "={{ JSON.stringify($json.ok ? { accepted: true } : { error: $json.status === 401 ? 'unauthorized' : 'invalid' }) }}",
    options: { responseCode: "={{ $json.status }}" },
  });
  const okIf = node("Signature ok?", "n8n-nodes-base.if", 2.2, [660, 300], {
    conditions: {
      options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
      conditions: [{ id: "c1", leftValue: "={{ $json.ok }}", rightValue: "", operator: { type: "boolean", operation: "true", singleValue: true } }],
      combinator: "and",
    },
    options: {},
  });
  const sw = node("By event type", "n8n-nodes-base.switch", 3.2, [880, 200], {
    rules: {
      values: types.map(([t], i) => ({
        conditions: {
          options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
          conditions: [{ id: "r" + i, leftValue: "={{ $json.event.type }}", rightValue: t, operator: { type: "string", operation: "equals" } }],
          combinator: "and",
        },
        renameOutput: true,
        outputKey: t,
      })),
    },
    options: { fallbackOutput: "none" },
  });
  const composes = types.map(([t, subject, text], i) =>
    setText("Compose " + t, [1100, 40 + i * 120], "=" + subject, "=" + text),
  );
  const channelIf = node("Email configured?", "n8n-nodes-base.if", 2.2, [1320, 200], stringIf("={{ $env.SMTP_ENABLED }}", "true"));
  const email = emailNode([1540, 120], "={{ $json.event.recipient.email }}");
  const mock = codeNode(
    "Mock channel (log)",
    [1540, 300],
    "runOnceForEachItem",
    code("const TO = $json.event.recipient.firstName + ' <' + $json.event.recipient.email + '>';", ...MOCK_COMMON),
  );
  const build = codeNode("Build write-back", [1760, 200], "runOnceForEachItem", buildWriteBack);
  const post = signedPost("Write back notify:<eventId>", [1980, 200]);

  const nodes = [webhook, verifyNode, respond, okIf, sw, ...composes, channelIf, email, mock, build, post];
  const connections = {
    [webhook.name]: { main: [[{ node: verifyNode.name, type: "main", index: 0 }]] },
    [verifyNode.name]: { main: [[{ node: respond.name, type: "main", index: 0 }]] },
    [respond.name]: { main: [[{ node: okIf.name, type: "main", index: 0 }]] },
    [okIf.name]: { main: [[{ node: sw.name, type: "main", index: 0 }], []] },
    [sw.name]: { main: composes.map((c) => [{ node: c.name, type: "main", index: 0 }]) },
    [email.name]: { main: [[{ node: build.name, type: "main", index: 0 }], [{ node: build.name, type: "main", index: 0 }]] },
    [channelIf.name]: { main: [[{ node: email.name, type: "main", index: 0 }], [{ node: mock.name, type: "main", index: 0 }]] },
    [mock.name]: { main: [[{ node: build.name, type: "main", index: 0 }]] },
    [build.name]: { main: [[{ node: post.name, type: "main", index: 0 }]] },
  };
  for (const c of composes) connections[c.name] = { main: [[{ node: channelIf.name, type: "main", index: 0 }]] };
  return workflow("lendloop-request-notification", "LendLoop: request notification", nodes, connections);
}

// ---------------------------------------------------------------------------------------------
// overdue-reminders
// ---------------------------------------------------------------------------------------------
function overdueReminders() {
  seq = 0;
  const schedule = node("Daily 09:00 UTC", "n8n-nodes-base.scheduleTrigger", 1.2, [0, 200], {
    rule: { interval: [{ field: "cronExpression", expression: "0 9 * * *" }] },
  });
  const manual = node("Manual trigger", "n8n-nodes-base.manualTrigger", 1, [0, 400], {});
  const signGet = codeNode(
    "Sign GET overdue-loans",
    [240, 300],
    "runOnceForAllItems",
    withSnippet(
      code(
        "const MAX_PAGES = 50; // hard cap: 50 x 200 loans",
        "const secret = $env.CONVEX_INBOUND_SECRET;",
        "const site = $env.CONVEX_SITE_URL;",
        "if (!secret || !site) throw new Error('CONVEX_INBOUND_SECRET and CONVEX_SITE_URL must be set');",
        "// Paging: the first run has no cursor; later runs receive the previous page's response (D8).",
        "if ($runIndex >= MAX_PAGES) throw new Error('overdue-loans pagination exceeded ' + MAX_PAGES + ' pages');",
        "const cursor = $input.first().json.nextCursor;",
        "const query = cursor ? '?afterEndDate=' + encodeURIComponent(cursor.endDate) + '&afterLoanId=' + encodeURIComponent(cursor.loanId) : '';",
        `const path = '${PATHS.overdueLoans}' + query;`,
        "const s = lendloopSignedRequest(secret, 'GET', path, '');",
        "return [{ json: { url: site.replace(/\\/+$/, '') + path, timestamp: s.timestamp, signature: s.signature } }];",
      ),
      code(SIGN_HELPERS, ""),
    ),
  );
  const fetchNode = node(
    "Fetch overdue loans",
    "n8n-nodes-base.httpRequest",
    4.2,
    [480, 300],
    {
      method: "GET",
      url: "={{ $json.url }}",
      sendHeaders: true,
      headerParameters: {
        parameters: [
          { name: "X-LendLoop-Timestamp", value: "={{ $json.timestamp }}" },
          { name: "X-LendLoop-Signature", value: "={{ $json.signature }}" },
        ],
      },
      options: { timeout: 10000, response: { response: { responseFormat: "json" } } },
    },
    RETRY,
  );
  const split = codeNode(
    "Split loans",
    [720, 300],
    "runOnceForAllItems",
    code(
      "const body = $input.first().json;",
      "if (!body || typeof body.today !== 'string' || !/^\\d{4}-\\d{2}-\\d{2}$/.test(body.today) || !Array.isArray(body.loans)) {",
      "  throw new Error('Unexpected overdue-loans response shape');",
      "}",
      "// The endpoint already caps at 200; enforce again locally.",
      "return body.loans.slice(0, 200).map((loan) => ({ json: { today: body.today, loan } }));",
    ),
  );
  const L = (n) => "$json.loan." + n;
  const compose = setText(
    "Compose reminder",
    [960, 300],
    `=Reminder: {{ ${L("toolName")} }} is overdue`,
    `=Hi {{ ${L("borrower.firstName")} }}, the {{ ${L("toolName")} }} you borrowed in {{ ${L("neighbourhoodName")} }} was due on {{ ${L("endDate")} }} and is {{ ${L("daysOverdue")} }} day(s) overdue. Please return it and mark it returned in LendLoop.`,
  );
  const channelIf = node("Email configured?", "n8n-nodes-base.if", 2.2, [1200, 300], stringIf("={{ $env.SMTP_ENABLED }}", "true"));
  const email = emailNode([1440, 220], "={{ $json.loan.borrower.email }}");
  const mock = codeNode(
    "Mock channel (log)",
    [1440, 400],
    "runOnceForEachItem",
    code("const TO = $json.loan.borrower.firstName + ' <' + $json.loan.borrower.email + '>';", ...MOCK_COMMON),
  );
  const build = codeNode(
    "Build write-back",
    [1680, 300],
    "runOnceForEachItem",
    withSnippet(
      code(
        "const secret = $env.CONVEX_INBOUND_SECRET;",
        "const site = $env.CONVEX_SITE_URL;",
        "if (!secret || !site) throw new Error('CONVEX_INBOUND_SECRET and CONVEX_SITE_URL must be set');",
        "const src = $('Split loans').item.json;",
        "const failed = Boolean($json.error);",
        "const channel = $env.SMTP_ENABLED === 'true' ? 'email' : 'mock';",
        "const body = {",
        "  idempotencyKey: 'reminder:' + src.loan.loanId + ':' + src.today,",
        "  loanId: src.loan.loanId,",
        "  kind: 'reminder',",
        "  status: failed ? 'failed' : 'sent',",
        "  channel,",
        "};",
        "if (failed) body.detail = lendloopRedact(($json.error && ($json.error.message || $json.error)) || 'send failed', 200);",
        "const rawBody = JSON.stringify(body);",
        `const path = '${PATHS.automationEvent}';`,
        "const s = lendloopSignedRequest(secret, 'POST', path, rawBody);",
        "return { json: { url: site.replace(/\\/+$/, '') + path, rawBody, idempotencyKey: body.idempotencyKey, timestamp: s.timestamp, signature: s.signature } };",
      ),
      code(REDACT, "", SIGN_HELPERS, ""),
    ),
  );
  const post = signedPost("Write back reminder:<loanId>:<date>", [1920, 300]);
  const morePages = node("More pages?", "n8n-nodes-base.if", 2.2, [720, 520], {
    conditions: {
      options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
      conditions: [
        {
          id: "c1",
          leftValue: "={{ $json.nextCursor !== null && $json.nextCursor !== undefined }}",
          rightValue: "",
          operator: { type: "boolean", operation: "true", singleValue: true },
        },
      ],
      combinator: "and",
    },
    options: {},
  });
  const nodes = [schedule, manual, signGet, fetchNode, morePages, split, compose, channelIf, email, mock, build, post];
  const link = (n) => [{ node: n.name, type: "main", index: 0 }];
  const connections = {
    [schedule.name]: { main: [link(signGet)] },
    [manual.name]: { main: [link(signGet)] },
    [signGet.name]: { main: [link(fetchNode)] },
    [fetchNode.name]: { main: [[...link(split), ...link(morePages)]] },
    [morePages.name]: { main: [link(signGet), []] },
    [split.name]: { main: [link(compose)] },
    [compose.name]: { main: [link(channelIf)] },
    [channelIf.name]: { main: [link(email), link(mock)] },
    [email.name]: { main: [link(build), link(build)] },
    [mock.name]: { main: [link(build)] },
    [build.name]: { main: [link(post)] },
  };
  return workflow("lendloop-overdue-reminders", "LendLoop: overdue reminders", nodes, connections);
}

// ---------------------------------------------------------------------------------------------
// error-handler
// ---------------------------------------------------------------------------------------------
function errorHandler() {
  seq = 0;
  const trigger = node("Error Trigger", "n8n-nodes-base.errorTrigger", 1, [0, 200], {});
  const build = codeNode(
    "Redact and sign",
    [240, 200],
    "runOnceForAllItems",
    withSnippet(
      code(
        "const secret = $env.CONVEX_INBOUND_SECRET;",
        "const site = $env.CONVEX_SITE_URL;",
        "if (!secret || !site) throw new Error('CONVEX_INBOUND_SECRET and CONVEX_SITE_URL must be set');",
        "const d = $input.first().json || {};",
        "const ex = d.execution || {};",
        "const wf = d.workflow || {};",
        "// Only these four facts leave n8n. The message is redacted (emails, tokens, long secrets) and capped at 500.",
        "const executionId = String(ex.id === undefined ? 'unknown-' + Date.now() : ex.id);",
        "const body = {",
        "  idempotencyKey: 'n8n-error:' + executionId,",
        "  workflowName: lendloopRedact(wf.name || 'unknown', 200) || 'unknown',",
        "  executionId,",
        "  lastNodeExecuted: lendloopRedact(ex.lastNodeExecuted || 'unknown', 200) || 'unknown',",
        "  message: lendloopRedact((ex.error && ex.error.message) || 'unknown error', 500) || 'unknown error',",
        "};",
        "const rawBody = JSON.stringify(body);",
        `const path = '${PATHS.workflowError}';`,
        "const s = lendloopSignedRequest(secret, 'POST', path, rawBody);",
        "return [{ json: { url: site.replace(/\\/+$/, '') + path, rawBody, idempotencyKey: body.idempotencyKey, timestamp: s.timestamp, signature: s.signature } }];",
      ),
      code(REDACT, "", SIGN_HELPERS, ""),
    ),
  );
  const post = signedPost("Report workflow error", [480, 200]);
  const nodes = [trigger, build, post];
  const connections = {
    [trigger.name]: { main: [[{ node: build.name, type: "main", index: 0 }]] },
    [build.name]: { main: [[{ node: post.name, type: "main", index: 0 }]] },
  };
  const wf = workflow(ERROR_WORKFLOW_ID, "LendLoop: error handler", nodes, connections);
  delete wf.settings.errorWorkflow; // an error workflow must not trigger itself
  return wf;
}

// ---------------------------------------------------------------------------------------------
// startup-check (task 9.1): proves the Code-node runner can require('crypto') and read both secrets
// ---------------------------------------------------------------------------------------------
function startupCheck() {
  seq = 0;
  const trigger = node("Manual trigger", "n8n-nodes-base.manualTrigger", 1, [0, 200], {});
  const check = codeNode(
    "Check runner",
    [240, 200],
    "runOnceForAllItems",
    code(
      "// Reports booleans only; never returns secret values.",
      "const r = { cryptoRequire: false, hmacWorks: false, inboundSecretSet: false, convexSecretSet: false, convexSiteUrlSet: false };",
      "try {",
      "  const c = require('crypto');",
      "  r.cryptoRequire = typeof c.createHmac === 'function';",
      "  r.hmacWorks = c.createHmac('sha256', 'k').update('x').digest('hex').length === 64;",
      "} catch (e) {}",
      "try {",
      "  r.inboundSecretSet = typeof $env.N8N_INBOUND_SECRET === 'string' && $env.N8N_INBOUND_SECRET.length >= 32;",
      "  r.convexSecretSet = typeof $env.CONVEX_INBOUND_SECRET === 'string' && $env.CONVEX_INBOUND_SECRET.length >= 32;",
      "  r.convexSiteUrlSet = typeof $env.CONVEX_SITE_URL === 'string' && $env.CONVEX_SITE_URL.length > 0;",
      "} catch (e) {}",
      "r.ok = Object.values(r).every(Boolean);",
      "if (!r.ok) throw new Error('Startup check failed (see D19 fallback): ' + JSON.stringify(r));",
      "return [{ json: r }];",
    ),
  );
  const wf = workflow("lendloop-startup-check", "LendLoop: startup check", [trigger, check], {
    [trigger.name]: { main: [[{ node: check.name, type: "main", index: 0 }]] },
  });
  delete wf.settings.errorWorkflow;
  return wf;
}

/** D21 data minimisation: successes are already recorded in automationEvents, so business workflows do not keep them. */
export const SUCCESS_RETENTION = {
  "lendloop-request-notification": "none",
  "lendloop-overdue-reminders": "none",
};

function workflow(id, name, nodes, connections) {
  return {
    id,
    name,
    active: false,
    nodes,
    connections,
    settings: {
      executionOrder: "v1",
      timezone: "UTC",
      errorWorkflow: ERROR_WORKFLOW_ID,
      saveDataErrorExecution: "all",
      saveDataSuccessExecution: SUCCESS_RETENTION[id] ?? "all",
      saveManualExecutions: true,
    },
    pinData: {},
    tags: [],
  };
}

export const WORKFLOWS = {
  "request-notification.json": requestNotification,
  "overdue-reminders.json": overdueReminders,
  "error-handler.json": errorHandler,
  "startup-check.json": startupCheck,
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes("--check");
  let stale = false;
  for (const [file, make] of Object.entries(WORKFLOWS)) {
    const out = JSON.stringify(make(), null, 2) + "\n";
    const path = root + "workflows/" + file;
    if (check) {
      if (!existsSync(path) || readFileSync(path, "utf8") !== out) {
        console.error("stale: n8n/workflows/" + file + " (run node n8n/scripts/build-workflows.mjs)");
        stale = true;
      }
    } else {
      writeFileSync(path, out);
      console.log("wrote n8n/workflows/" + file);
    }
  }
  if (stale) process.exit(1);
}
