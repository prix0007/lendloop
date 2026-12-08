# LendLoop security

Status: **designed to** the SOC 2 Trust Services Criteria (TSC). **Not certified, not audited.** Certification needs organisational controls and an observation period; see [PRODUCTION.md](PRODUCTION.md).

Behaviour source: `openspec/changes/add-lendloop-mvp/design.md` (D1-D22) and `specs/*/spec.md`. Every control below points to a file; test paths follow the ownership in [CONTRACTS.md](CONTRACTS.md) section 2 (`tests/convex/<agent>/`). Paths marked "(Wave 1)" are produced by parallel build agents and are confirmed during integration (task 16.2); a control without a resolving path at that point is a defect in this document or in the code.

## 1. Assets and trust boundaries

| Asset | Where it lives |
|---|---|
| Identity (subject, email, first name) | Clerk, mirrored in `users` |
| Authorization state (roles, membership, trusted lender) | Convex only: `users.platformAdmin`, `memberships` (`convex/schema.ts`) |
| Tenant data (tools, loans, chat, audit) | Convex, one shared schema, every row `tenantId`-scoped |
| Secrets (HMAC x2, Clerk webhook secret, Clerk keys) | Convex env, n8n env/credentials, `.env.local`; never in git |
| Notification content | transits n8n; retained at most 7 days |

Boundaries: browser to Convex (Clerk JWT), Clerk to Convex (Svix webhook), Convex to n8n and n8n to Convex (HMAC, separate secret per direction), n8n to SMTP.

## 2. Threat model (STRIDE-lite, design D20)

| Threat | Mitigation | Evidence |
|---|---|---|
| Forged webhooks or HTTP calls | HMAC per direction; Svix for Clerk | `convex/lib/hmac.ts`, `convex/n8nHttp.ts`, `convex/clerkWebhook.ts`; tests `tests/convex/integration/`, `tests/fixtures/hmac-vectors.json` |
| Replay or endpoint substitution | +/-300 s window, method and path inside the signed string, idempotency keys | `canonicalString` and `SIGNATURE_WINDOW_SECONDS` in `convex/lib/hmac.ts`, `convex/lib/contracts.ts`; `tests/convex/integration/` |
| Cross-tenant data leakage | `tenantId` on every row; D2 loaders; tenant-prefixed indexes; slug resolution only for members | `convex/lib/auth.ts`, `convex/schema.ts`; `tests/convex/auth-roles/auth.test.ts`, `tests/convex/matrix/` (isolation matrix, Wave 1) |
| Privilege escalation or IDOR | roles only in Convex; lock-out guards; `ownerId` taken from the caller, never from args | `convex/lib/auth.ts`, `convex/model/membership.ts`, `convex/members.ts`; `tests/convex/auth-roles/`, `tests/convex/matrix/` |
| Invite guessing or reuse | 256-bit tokens, only SHA-256 stored, expiry, use limit, revocation, redemption rate limit, generic errors | `convex/invites.ts`, `convex/lib/rateLimits.ts`, `convex/lib/validators.ts`; `tests/convex/tenancy/` |
| Chat abuse or XSS | text-only rendering, length and rate limits, blocking, reporting, hiding, audit | `convex/chat.ts`, `LIMITS.message`, `RATE_LIMITS.chatSend`; `tests/convex/chat/`; `scripts/check-contracts.mjs` bans `dangerouslySetInnerHTML` |
| PII disclosure | 2-key public payload; n8n allow-list; no chat data to n8n; counts-only dashboards; redacted errors | `convex/lib/views.ts`, `vLoanEventPayload` in `convex/lib/contracts.ts`, `convex/model/loanEvents.ts`, `convex/dashboard.ts`; `tests/convex/integration/loanEvents.test.ts`, `tests/convex/dashboard/` |
| Secret leakage | env vars and n8n credentials only; secret scan in CI; exported workflow JSON reviewed | `.github/workflows/ci.yml`; `.github/workflows/n8n.yml` (Wave 1); `n8n/.env.example` (Wave 1) |
| Repudiation | append-only `auditLog`; platform-admin oversight access audited | `convex/lib/audit.ts`, `convex/model/adminAudit.ts`; `tests/convex/auth-roles/` |
| XSS, clickjacking, MIME sniffing | React escaping, per-request nonce CSP (`script-src` without `unsafe-inline`; every page is rendered dynamically so Next.js can apply the nonce), `frame-ancestors 'none'`, other security headers | `lib/csp.ts`, `proxy.ts`, `next.config.ts`; `tests/ui/tenancy/` (Wave 1) |
| Abuse and brute force | rate limits | `convex/lib/rateLimits.ts`: `loanRequest` 10/h, `chatSend` 30/min, `inviteRedeem` 10/h; `tests/convex/loans/`, `tests/convex/chat/`, `tests/convex/tenancy/` |

## 3. Control catalogue

| ID | Control | Implementation | Test |
|---|---|---|---|
| AC-1 | Authentication on every operation; no anonymous backend access except `tenants.listPublicTools` | `convex/lib/auth.ts` (`requireUser`), `convex/auth.config.ts` (Clerk issuer), `proxy.ts` | `tests/convex/auth-roles/auth.test.ts` |
| AC-2 | Single authorization choke point; every public function opens with a D2 helper | `convex/lib/auth.ts`; consistency grep in task 16.2 | `tests/convex/matrix/` |
| AC-3 | Missing, foreign or invisible resources return `NOT_FOUND`; low role returns `FORBIDDEN` | `loadTool`, `loadLoanAs`, `loadConversationAs` in `convex/lib/auth.ts`; `convex/lib/errors.ts` | `tests/convex/auth-roles/auth.test.ts`, `tests/convex/matrix/` |
| AC-4 | Roles server-controlled; no self-promotion; bootstrap only for allow-listed email | `convex/platform.ts`, `convex/users.ts`, `convex/model/membership.ts` | `tests/convex/auth-roles/` |
| AC-5 | Lock-out guards (last tenant admin, last platform admin, last-admin leave) | `convex/members.ts`, `convex/platform.ts`, `convex/model/membership.ts` | `tests/convex/auth-roles/`, `tests/convex/tenancy/` |
| AC-6 | Role and membership changes take effect immediately (checked per call against Convex, not token claims) | `requireMember` / `requireTenantAdmin` in `convex/lib/auth.ts` | `tests/convex/auth-roles/`, `e2e/` (demoted admin) |
| AC-7 | Member removal or leaving revokes access and withdraws listings and pending requests | `withdrawMember` (`convex/model/membership.ts`), `withdrawTool` (`convex/model/toolLifecycle.ts`), `cancelPendingRequestsOf` (`convex/model/loanLifecycle.ts`) | `tests/convex/tools/withdraw.test.ts`, `tests/convex/loans/cancelPending.test.ts`, `tests/convex/auth-roles/` |
| TI-1 | Tenant isolation by `tenantId` on every row and tenant-prefixed indexes; bounded reads | `convex/schema.ts`; rule 3 in CONTRACTS.md | `tests/convex/matrix/` |
| TI-2 | Platform-admin oversight access is audited and server-enforced: `requireMember` only admits an oversight viewer holding a one-hour grant that `platform.recordOversight` creates together with the `oversight.accessed` audit row; the UI (`TenantGate`) records it once per tenant visit before any tenant query runs. Admin writes in oversight carry `metadata.oversight`. Reads of reported DMs by an admin are not separately audited | `requireMember` oversight path in `convex/lib/auth.ts`, `convex/platform.ts`, `components/app/oversight-recorder.tsx` | `tests/convex/auth-roles/oversight.test.ts`, `tests/ui/app/tenant-gate.test.tsx` |
| IN-1 | Invite tokens hashed at rest, expiring, revocable, use-limited, rate-limited | `convex/invites.ts`, `convex/lib/rateLimits.ts`, `LIMITS.inviteMaxTtlDays` | `tests/convex/tenancy/` |
| IN-2 | Input validation against `LIMITS`; uniform `ConvexError {code,message,field?}` | `convex/lib/validators.ts`, `convex/lib/errors.ts` | `tests/convex/loans/`, `tests/convex/tools/` |
| IN-3 | Loan date rules (UTC, max 30 days, max 90 days lead, no past start) | `convex/lib/dates.ts` | `tests/convex/loans/` |
| PI-1 | Loan state machine; illegal transitions rejected | `convex/model/loanLifecycle.ts`, `convex/loans.ts` | `tests/convex/loans/` |
| PI-2 | No overlapping approved loans, safe under concurrency (Convex serializable transactions, D5) | `convex/loans.ts` (`approve`) | `tests/convex/loans/` |
| PI-3 | Dashboard counters kept in step by triggers, verified against a full recount | `convex/lib/counters.ts`, `convex/lib/functions.ts`; guard in `scripts/check-contracts.mjs` | `tests/convex/dashboard/` |
| IS-1 | HMAC-SHA256 over `${ts}.${METHOD}.${path}.${body}`, constant-time compare, +/-300 s, secret per direction | `convex/lib/hmac.ts`, `convex/lib/contracts.ts`, `n8n/lib/sign.js` (Wave 1) | `tests/convex/integration/`, `tests/fixtures/hmac-vectors.json`, n8n sign tests |
| IS-2 | Idempotency keys `notify:`, `reminder:`, `n8n-error:`; only `failed` to `sent` upgrade | `keys` in `convex/lib/contracts.ts`, `convex/automation.ts` | `tests/convex/integration/` |
| IS-3 | Clerk webhooks verified with Svix; never grants roles or creates memberships; `user.deleted` withdraws memberships and clears `platformAdmin`, and audits any resulting admin orphaning (`governance.admin_orphaned`, `governance.platform_admin_orphaned`) | `convex/clerkWebhook.ts`, `convex/users.ts` | `tests/convex/auth-roles/users.test.ts` |
| IS-4 | Transactional outbox, retries 1m/5m/30m/2h/6h, then `failed`; cron sweep; admin requeue | `convex/outbox.ts`, `convex/crons.ts`, `convex/model/loanEvents.ts`, `convex/model/adminAutomation.ts` | `tests/convex/integration/` |
| DM-1 | n8n payload is an exact allow-list; no chat content; no tokens | `vLoanEventPayload` in `convex/lib/contracts.ts`, `convex/model/loanEvents.ts` | `tests/convex/integration/loanEvents.test.ts` |
| DM-2 | Public catalog exposes only tool name and category, bounded to `LIMITS.publicCatalogMax` | `convex/tenants.ts` (`listPublicTools`), `convex/lib/views.ts` | `tests/convex/tenancy/` |
| DM-3 | Only `vUserSearchRow` carries an email (platform-admin search) | `convex/lib/views.ts`, `convex/platform.ts` | `tests/convex/auth-roles/` |
| DM-4 | No emails, tokens or message bodies in logs or audit metadata | CONTRACTS.md rule 5; `convex/lib/audit.ts` | reviewed in task 16.2; spot tests in `tests/convex/*/` |
| DM-5 | Workflow error messages are redacted before storage | `convex/automation.ts` (`recordWorkflowError`) | `tests/convex/integration/` |
| CH-1 | Chat visible only to participants; channel access via active membership; admins read DMs only after a report | `convex/lib/auth.ts` (`loadConversationAs`), `convex/chat.ts`, `convex/model/chatThreads.ts` | `tests/convex/chat/` |
| CH-2 | Hidden or deleted message bodies replaced server-side; loan threads read-only after close; blocking | `convex/chat.ts`, `convex/model/chatThreads.ts` | `tests/convex/chat/threads.test.ts` |
| CH-3 | Messages rendered as text only | `scripts/check-contracts.mjs` (bans `dangerouslySetInnerHTML`), `components/chat/` (Wave 1) | `npm run check:contracts`, `tests/ui/chat/` |
| AU-1 | Append-only audit of every state change | `convex/lib/audit.ts` (`writeAudit`), `convex/admin.ts` (`auditLog`) | `tests/convex/auth-roles/`, per-module tests |
| WS-1 | CSP (per-request nonce, set in `proxy.ts`) and security headers (`next.config.ts`). Runtime verification in a real browser is still pending | `lib/csp.ts`, `next.config.ts`, `proxy.ts` | `tests/node/csp.test.ts`, `tests/ui/tenancy/` |
| WS-2 | `check:contracts` forbids bypassing the trigger-wrapped mutation builders | `scripts/check-contracts.mjs`, `convex/lib/functions.ts` | CI |
| CM-1 | CI gates: typecheck, lint, contract check, tests, build, `npm audit` | `.github/workflows/ci.yml`, `package.json` scripts | CI |
| CM-2 | Pinned versions (exact Next, React, Tailwind; lockfile; `n8nio/n8n:2.49.9`) | `package.json`, `package-lock.json`, `docker-compose.yml` (Wave 1) | CI |
| SC-1 | No committed secrets; secret scan; exported workflows reviewed | `.github/workflows/ci.yml`, `.github/workflows/n8n.yml` (Wave 1) | CI |

## 4. Data minimisation (design D21)

| Data | Purpose | Visible to |
|---|---|---|
| email | notifications; platform-admin search | the user; n8n only as the event recipient; platform admins (search only) |
| first name | social context | members of shared neighbourhoods; n8n messages |
| membership and role | access | the member; that neighbourhood's admins; platform admins |
| chat messages | coordination | participants; admins only for reported messages |
| tool name and category | catalog | public when the neighbourhood's catalog is on |
| loan dates and status | lending | participants and admins |
| aggregates | operations | admins, counts only |

Not collected: surname, phone, address, payment details, presence. n8n keeps execution data at most 7 days (`EXECUTIONS_DATA_MAX_AGE` in `docker-compose.yml`, Wave 1).

## 5. SOC 2 TSC mapping (design D22)

| Criterion | Control IDs | Notes |
|---|---|---|
| CC6.1 logical access | AC-1, AC-2, AC-3, TI-1 | Clerk plus Convex-held authorization |
| CC6.2 provisioning and deprovisioning | IN-1, AC-4, AC-7 | invite, approval, removal; CLI bootstrap |
| CC6.3 role changes and least privilege | AC-4, AC-5, AC-6, AU-1 | role UI with guards and audit |
| CC6.6 boundaries | IS-1, IS-3, WS-1 | HMAC, Svix, CSP |
| CC6.7 data in transit | IS-1, WS-1 | HTTPS enforced by hosting; HSTS header |
| CC7.2 / CC7.3 monitoring and incidents | AU-1, IS-4, PI-3 | audit log, dashboards, `failed` outbox, n8n error workflow |
| CC8.1 change management | CM-1, CM-2, WS-2 | CI gates, pinned versions; branch protection and PR review are organisational (PRODUCTION.md) |
| C1.1 confidentiality | DM-1 to DM-5, CH-1, SC-1 | |
| A1.2 availability | IS-4, IS-2 | retries, sweep, idempotent replays; backups and DR are organisational |
| PI1.2 / PI1.3 processing integrity | IN-2, IN-3, PI-1, PI-2, PI-3, IS-2 | |

## 6. Known gaps and accepted trade-offs

- Not certified. No audit period, no formal policies, no vendor risk programme, no security training, no penetration test: see PRODUCTION.md.
- At-least-once delivery: a duplicate notification email is possible; production dedupe is described in PRODUCTION.md.
- Dates are UTC calendar strings; a per-user timezone is future work.
- Deletes of listings and messages are soft so history keeps references.
- Admins can read a DM after a message in it is reported; the UI tells users this.
- Tenancy is logical (shared schema), not physical; a defect in a loader would affect all tenants, which is why the isolation matrix is a release gate.
- Clerk, Convex and the hosting provider are sub-processors; their own attestations are relied on, not re-verified here.

## 7. Reporting a vulnerability

Report privately to the repository owner; do not open a public issue. A named security contact and response SLA must be set before launch (PRODUCTION.md).
