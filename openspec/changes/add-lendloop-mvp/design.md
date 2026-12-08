# Design

## Context

Greenfield: the repository contains only `PRD.md` and this OpenSpec change (see `proposal.md`, "Why"). The stack is fixed by the brief: Next.js App Router, Clerk, Convex, n8n and TypeScript. The owner added four things beyond the brief:
- multi-tenancy by neighbourhood
- two-level roles with a management UI
- admin dashboards
- real-time chat

n8n runs self-hosted in Docker, **pinned to `n8nio/n8n:2.49.9`**, which is npm's `stable` tag as of 2026-12-08. Notifications go to a logged mock by default and to SMTP optionally, with Mailpit used locally. The owner has a Clerk application and a Convex account. Secrets are entered by the owner and never committed.

Requirements live in `specs/*/spec.md`. This document covers only how they are met.

## Goals / Non-Goals

**Goals:**
- Tenant isolation by construction: every tenant-scoped row carries `tenantId`, and the only way to read it is through membership-checked loaders.
- One place where authorization is enforced (the backend), with the same checks in every function.
- Automation that is reliable by construction: a transactional outbox, idempotent write-backs, and visible failure states.
- Real-time chat and dashboards built on Convex live queries, with no extra realtime infrastructure.
- Data minimisation that tests can check (public payload shape, n8n payload allow-list, no chat data leaving the app).
- Designed to the SOC 2 Trust Services Criteria, with a mapping from each criterion to its control.
- A build that agents can run in parallel: contracts frozen first, and disjoint file ownership after that.

**Non-Goals:**
- SOC 2 certification. That needs organisational controls and an audit period; `docs/PRODUCTION.md` lists what is missing.
- Chat attachments, typing indicators, presence, message editing, and push or email notifications for chat.
- Payments, images, geo search, and moving a listing between neighbourhoods.
- Self-service creation of neighbourhoods by non-admins.
- Isolated data stores per tenant (see D18).

## Decisions

### D1. Where roles live
- `users.platformAdmin` (boolean) holds the platform role.
- `memberships.role` (`admin` | `member`), `memberships.trustedLender` and `memberships.status` hold the neighbourhood-level state.
- All of these are written only by role-management mutations and the internal bootstrap. Clerk supplies identity only (subject, email, first name).
- *Alternative:* Clerk Organizations and `publicMetadata` roles. Rejected: they're stale until the token refreshes, they put authorization data in a second system, any change there is unaudited, and they would split tenancy data between two systems.

### D2. A single authorization choke point
`convex/lib/auth.ts` provides these helpers:
- `requireUser(ctx)` returns the user record.
- `requirePlatformAdmin(ctx)`
- `requireMember(ctx, tenantId)` returns the user and their membership. It requires an `active` membership; a platform admin passes in oversight mode, and that access is audited.
- `requireTenantAdmin(ctx, tenantId)`
- `loadTool`, `loadLoanAs`, `loadConversationAs`: these check that the resource's `tenantId` equals the requested tenant **and** that the caller has the right role on it.

Resources that are missing, belong to another tenant, or that the caller may not see all throw `NOT_FOUND`. A role that is too low throws `FORBIDDEN`. Every public query and mutation calls one of these first. Review and the RBAC and tenant-isolation test matrices enforce this.

### D3. Function surface and RBAC
Every tenant-scoped function takes `tenantId`. The client resolves it from the URL slug with `tenants.bySlug`, which only returns a tenant to its members, or to anyone when the public catalog is on.

| Module | Public functions | Who can call them |
|--------|------------------|-------------------|
| `tenants` | `listPublicTools` (q) | anyone |
| | `bySlug`, `myMemberships` (q) | user |
| | `create`, `rename`, `setPublicCatalog` (m) | platform admin |
| `invites` | `create`, `revoke`, `list` (m/q) | tenant admin |
| | `redeem` (m) | user |
| `members` | `list`, `approve`, `reject`, `remove`, `setRole`, `setTrustedLender` | tenant admin or platform admin |
| | `leave` (m) | member |
| `platform` | `listTenants`, `searchUsers`, `setPlatformAdmin`, `assignTenantAdmin` | platform admin |
| `users` | `me` (q), `ensure` (m) | user |
| `tools` | `list`, `listMine` (q), `create` (m) | member |
| | `update`, `remove` (m) | owner |
| `loans` | `request` (m) | member who isn't the owner |
| | `approve`, `decline`, `markReturned` (m) | owner |
| | `cancel` (m) | borrower |
| | `listMyRequests`, `listIncoming` (q) | member |
| | `activity` (q) | participant or admin |
| `chat` | `listConversations`, `messages` (paginated), `unreadTotal` (q); `send`, `markRead`, `openDm`, `deleteOwn`, `report`, `block`, `unblock` (m) | participant |
| | `listReported`, `hide` | tenant admin |
| `admin` | `listLoans`, `listFailedAutomation`, `auditLog` (q); `removeListing`, `requeueOutbox` (m) | tenant admin or platform admin |
| `dashboard` | `tenant` (q) | tenant admin or platform admin |
| | `platform` (q) | platform admin |

These are internal only:
- `platform.bootstrap`
- `users.upsertFromClerk`
- `outbox.deliver`, `outbox.sweep`
- `automation.recordEvent`, `automation.recordWorkflowError`
- `loans.listOverdueInternal`
- `seed.run` (dev only)

### D4. Data model
Every tenant-scoped index starts with `tenantId`.

| Table | Key fields | Indexes |
|-------|-----------|---------|
| `users` | clerkId, email, firstName, platformAdmin, lastTenantId?, createdAt | by_clerkId, by_email |
| `tenants` | slug, name, publicCatalog, createdAt | by_slug, by_publicCatalog |
| `memberships` | tenantId, userId, role, trustedLender, status, joinedAt | by_tenant_status, by_user, by_tenant_user |
| `invites` | tenantId, tokenHash, expiresAt, maxUses?, uses, requiresApproval, revokedAt?, createdBy | by_tokenHash, by_tenant |
| `tools` | tenantId, ownerId, name, category, condition, description, isActive, deletedAt?, removedBy?, removalReason?, timestamps | by_tenant_active_category, by_tenant_owner, by_active_public |
| `loans` | tenantId, toolId, ownerId, borrowerId, startDate, endDate, status, createdAt, decidedAt?, returnedAt? | by_tenant_tool_status, by_tenant_borrower, by_tenant_owner, by_status_endDate |
| `conversations` | tenantId, kind (loan/channel/dm), loanId?, dmKey? (`minUserId:maxUserId`), lastMessageAt, readOnly | by_tenant_kind, by_loan, by_tenant_dmKey |
| `conversationParticipants` | conversationId, tenantId, userId, lastReadAt | by_user_tenant, by_conversation_user |
| `messages` | conversationId, tenantId, authorId, body (≤2000), createdAt, deletedAt?, hiddenBy?, reported | by_conversation_created, by_tenant_reported |
| `blocks` | tenantId, blockerId, blockedId | by_pair |
| `outbox` | tenantId, eventId, type, loanId, payload, status, attempts, nextAttemptAt, lastError?, createdAt | by_status_next, by_tenant_status, by_eventId |
| `automationEvents` | tenantId?, idempotencyKey, loanId?, kind, status, channel?, detail?, createdAt, updatedAt | by_key, by_loan_created, by_tenant_kind_created |
| `auditLog` | tenantId?, actorId?, action, targetType, targetId, metadata?, at | by_tenant_at, by_target |

Notes:
- **Channel participation** comes from `memberships`, so nobody has to be added to or removed from a channel. Channel read pointers live in `conversationParticipants`, which is created the first time a member opens the channel.
- **Deletes** of listings and messages are soft, so history keeps its references.
- **Dates** are UTC calendar strings.

### D5. Overlap safety comes from Convex serializability
`approve` reads the tool's `approved` loans through `by_tenant_tool_status` and checks for overlap in the same mutation that patches the status. Convex's optimistic concurrency control makes two concurrent approvals conflict, so one is retried and then sees the other's result.

### D6. Transactional outbox for Convex → n8n
Loan mutations insert an `outbox` row (allow-listed payload, including `neighbourhood.name`) and call `scheduler.runAfter(0, internal.outbox.deliver)`. Both are part of the same transaction.
- `deliver` (an action) signs the request and POSTs it with a 10 s timeout.
- Results are recorded through an internal mutation, and retries are scheduled at 1m, 5m, 30m, 2h and 6h, then the row is marked `failed`.
- A cron (`outbox.sweep`, every 10 min) re-dispatches rows that are stuck.
- Delivery state is mirrored into `automationEvents` (`kind=delivery`) so the activity feed can use it.

### D7. Signature scheme
`HMAC-SHA256(secret, "${ts}.${METHOD}.${path}.${rawBody}")`, sent as `X-LendLoop-Signature: sha256=<hex>`, with a ±300 s window and separate secrets for each direction.
- Convex uses `crypto.subtle` with a constant-time compare.
- n8n signs and verifies in a Code node. The logic lives in `n8n/lib/sign.js`, and a CI diff check keeps the Code nodes identical to it. Both sides are tested against the same fixed vectors.

### D8. Idempotency
- The keys are `notify:<eventId>`, `reminder:<loanId>:<date>` and `n8n-error:<executionId>`.
- Each key is looked up and inserted in a single serializable mutation, which makes it effectively unique. The only allowed upgrade is `failed` → `sent`.
- The overdue query leaves out loans that already have a `sent` reminder for today. It runs across all tenants, because the platform-level n8n job has no tenant of its own.

### D9. n8n webhook acknowledges early
After verifying the signature, `request-notification` responds 202 *before* sending. Failures after that point are handled by node retries, the error workflow and a `failed` write-back.

### D10. Rate limiting
`@convex-dev/rate-limiter` applies these limits:
- `loans.request`: 10 per hour per user
- `chat.send`: 30 per minute per user
- `invites.redeem`: 10 per hour per user, to stop token guessing

### D11. Web layer
- **Routes:** `/`, `/n/[slug]` (public catalog), `/n/[slug]/(app)/{tools,my-listings,my-requests,incoming,chat,admin,admin/members,admin/audit,dashboard}`, `/platform`, `/join/[token]` and `/join`.
- **Auth:** `proxy.ts` (Next 16 renamed the `middleware` convention to `proxy`) protects everything except `/`, `/n/[slug]` and sign-in/sign-up. A layout resolves the slug to `tenantId` once and passes it down through context.
- **Providers:** `ConvexProviderWithClerk`, using the Clerk JWT template `convex`.
- **UI:** Tailwind with shadcn/ui and `sonner`. Chat messages are rendered as text nodes only, with no `dangerouslySetInnerHTML` anywhere.
- **Headers:** a CSP plus the other security headers in `next.config.ts`.

### D12. Clerk user sync
`/clerk-webhook` verifies requests with Svix and upserts users. `users.ensure` does a lazy upsert when the user signs in. Neither path writes `platformAdmin` or anything in `memberships`.

### D13. Testing
- **Backend:** `convex-test` with `vitest`, covering:
  - the RBAC matrix
  - the **tenant-isolation matrix**: every tenant-scoped function is called with identifiers from a foreign tenant and must return NOT_FOUND
  - the state machine
  - overlap
  - HMAC vectors
  - idempotency
  - outbox backoff
  - the chat access rules
  - the lock-out guards
  - counters checked against a full recount
- **End to end:** Playwright with Clerk testing tokens, including a two-browser chat test that checks a message arrives live.
- **n8n:** `n8n/lib/sign.js` is unit-tested against the shared vectors.

### D14. Multi-agent build (owner requirement)
- **Coding:** Sonnet agents, as many in parallel as dependencies allow.
- **Orchestration:** Opus writes the contracts, merges branches and owns consistency.
- **Parallelism:** contracts are frozen in Wave 0. Wave 1 agents work in separate git worktrees with disjoint file ownership. The task groups in `tasks.md` correspond one-to-one with the agents.

| Wave | Who | Task groups |
|------|-----|-------------|
| 0 | Opus | 1 (scaffold and contracts) |
| 1 | **14 Sonnet agents in parallel** | 2 auth-roles · 3 tenancy · 4 tools · 5 loans · 6 integration-backend · 7 chat-backend · 8 dashboard-backend · 9 n8n · 10 ui-public-tenancy · 11 ui-lending · 12 ui-admin-roles-dashboard · 13 ui-chat · 14 e2e-harness · 15 docs |
| 2 | Opus | 16 (merge order 2→3→6→4→5→7→8→10→11→12→13→9→14→15; full suite after each merge; consistency pass) |
| 3 | Sonnet reviewers and fixers, Opus verifies | 17 |

### D15. Shared-schema multi-tenancy
All tenants share one Convex deployment, and every tenant-scoped row carries `tenantId`.
- **Enforcement:** the D2 loaders, indexes that start with `tenantId`, and the isolation test matrix.
- *Alternative:* a Convex deployment per tenant. Rejected: n8n would need one integration per tenant, cross-tenant platform dashboards would be impossible, and running many deployments costs too much for a neighbourhood product.
- *Alternative:* Clerk Organizations as the tenancy system of record. Rejected for the reasons given in D1.

### D16. Invite tokens
- **Generation:** 32 random bytes, base64url-encoded, shown once to the admin. Only their SHA-256 (`tokenHash`) is stored.
- **Redemption:** hashes the presented token, then checks expiry, revocation and the use count, all in one mutation.
- **Errors:** invalid tokens get a generic error that doesn't name the tenant.
- **Rate limit:** see D10.

### D17. Chat on Convex live queries
- **Live updates:** `chat.messages` is a paginated query, newest first, so clients see new messages automatically through the reactive subscription. That meets the 2-second requirement without WebSockets of our own.
- **Unread counts:** derived from `lastMessageAt` compared with the participant's `lastReadAt`. Exact counts come from a per-conversation index range limited to 99, shown as "99+" beyond that.
- **Loan threads:** created inside `loans.request` and set to `readOnly` by the transitions that close the loan.
- **DMs:** `openDm` creates or gets the conversation by `dmKey`. Blocks are checked in `send`.
- **Hiding and deleting:** these set flags, and the query replaces the body server-side, so hidden text never reaches clients.
- **Admin access to DMs:** allowed only when `reported` is true on a message in that conversation.

### D18. Dashboard counters
`@convex-dev/aggregate` (TableAggregate) keeps per-tenant counts:
- loans by status, keyed by `[tenantId, status]`
- active tools
- memberships by status
- outbox `failed` rows

They are kept in step automatically: `lib/counters.ts` registers each aggregate's trigger (convex-helpers `Triggers`), and `lib/functions.ts` exports `mutation`/`internalMutation` wrapped with `triggers.wrapDB`, so every write to those tables updates the counts in the same transaction. App code must import mutation builders from `lib/functions.ts` (enforced by `scripts/check-contracts.mjs` in CI). The overdue and "last 7 days" figures come from bounded index range queries. The platform dashboard sums the per-tenant aggregates. A test checks the aggregates against a full recount after randomised operations.

### D19. Pinning n8n 2.49.9 (task runners)
In n8n 2.x, Code nodes run in task runners. Access to `$env` is governed by `N8N_BLOCK_ENV_ACCESS_IN_NODE`, and access to built-in modules must be allowed for the runner with `NODE_FUNCTION_ALLOW_BUILTIN=crypto`.
- **Compose setup:** pins `n8nio/n8n:2.49.9` and sets both variables. It also pins exact tags for Postgres and Mailpit, chosen and recorded at implementation.
- **Startup check:** task 9.1 checks the runner can `require('crypto')` and read the two secrets.
- **Fallback:** if that check fails, signing moves to the built-in Crypto node (HMAC), with secrets supplied through n8n credentials. The specs don't change either way.

### D20. Threat model (STRIDE-lite)

| Threat | Mitigation |
|--------|-----------|
| Forged webhooks or HTTP calls | HMAC per direction (D7); Svix for Clerk |
| Replay or endpoint substitution | timestamp window; method and path in the signature; idempotency keys |
| **Cross-tenant data leakage** | `tenantId` on every row; D2 loaders; isolation matrix tests; slug resolution only for members |
| Privilege escalation or IDOR | roles only in Convex (D1); lock-out guards; `ownerId := caller` |
| **Invite guessing or reuse** | 256-bit tokens; hashes stored instead of tokens; expiry, use limit, revocation; redemption rate limit; generic errors |
| **Chat abuse or XSS** | text-only rendering; length and rate limits; blocking; reporting; hiding; audit |
| PII disclosure | public payload of 2 keys; n8n allow-list; no chat data to n8n; dashboards show counts only; redacted error messages |
| Secret leakage | env vars and n8n credentials only; gitleaks in CI; exported JSON reviewed |
| Repudiation | append-only `auditLog`; platform-admin oversight access audited |
| Web (XSS, clickjacking) | React escaping; CSP; frame-ancestors none |

### D21. Data minimisation

| Data | Purpose | Visible to |
|------|---------|-----------|
| email | notifications; platform-admin search | the user; n8n only as the event's recipient or borrower; platform admins (search) |
| first name | social context | members of shared neighbourhoods; n8n messages |
| membership and role | access | the member; that neighbourhood's admins; platform admins |
| chat messages | coordination | participants; admins only per D17 |
| tool name and category | catalog | public (when the neighbourhood's catalog is on) |
| loan dates and status | lending | participants and admins |
| aggregates | operations | admins (counts only) |

These are not collected: surname, phone number, address, payment details, presence. n8n keeps execution data for at most 7 days.

### D22. SOC 2 TSC mapping (designed-to, not certified)

| Criterion | Control |
|-----------|---------|
| CC6.1 / CC6.3: logical access, least privilege | Clerk auth; D1–D3; tenant isolation (D15); internal-only functions |
| CC6.2: provisioning and deprovisioning | invite flow (D16); approval; removal and leaving revoke access immediately; CLI bootstrap |
| CC6.3: role changes | role-management UI with guards and audit |
| CC6.6 / CC6.7: boundaries, data in transit | HTTPS; HMAC (D7); security headers |
| CC7.2 / CC7.3: monitoring | auditLog; dashboards (D18); outbox `failed` state; n8n error workflow |
| CC8.1: change management | CI gates; PR template; branch protection recommended; pinned dependency and image versions (D19) |
| C1.1: confidentiality | D21; chat kept inside the app; secret handling |
| A1.2: availability | outbox retries and sweep; idempotent replays |
| PI1.2 / PI1.3: processing integrity | validators; state machine; serializable overlap check; idempotency; counters checked against a recount |

## Risks / Trade-offs

- **[Risk] A loader is missed, causing cross-tenant leakage.** → Every function goes through the D2 helpers; the isolation matrix covers every exported function, generated from `api`; Opus runs a grep-based consistency pass in Wave 2.
- **[Risk] n8n 2.x task-runner sandboxing blocks `crypto` or `$env`.** → D19 startup check, with a fallback that doesn't change the specs.
- **[Risk] Counters drift from the real data.** → Every write path uses one helper; a test checks counters against a full recount; an internal admin command rebuilds the aggregates.
- **[Risk] A large channel's reactive queries get expensive.** → Pagination (50 per page), indexed queries, and unread counts capped at 99.
- **[Risk] Clock skew breaks the ±300 s window.** → NTP-synced hosts; 401s show up in the error workflow.
- **[Risk] At-least-once delivery can send a duplicate notification.** → Documented; production dedupe is in `docs/PRODUCTION.md`.
- **[Trade-off] UTC dates; soft deletes; admins can see reported DMs.** → All documented. Users are told in the UI that reporting gives admins access.
- **[Risk] 14 parallel agents drift from the contracts.** → Contracts frozen in Wave 0; typed stubs; the Opus consistency pass.

## Migration Plan

Greenfield, so there's no data migration. Rollout:
1. `docker compose up -d`: `n8nio/n8n:2.49.9`, Postgres and Mailpit.
2. `npx convex dev`. Set the Convex env vars: `N8N_WEBHOOK_URL`, both HMAC secrets, `CLERK_JWT_ISSUER_DOMAIN`, `CLERK_WEBHOOK_SECRET` and `PLATFORM_ADMIN_EMAILS`.
3. Import the three workflows, set the n8n env and credentials, and activate them.
4. `npm run dev`. Sign in, then run `npx convex run platform:bootstrap '{"email":"…"}'`. Create the first neighbourhood, assign its admin, and create an invite.

Rollback is to deactivate the n8n workflows. Outbox rows keep accumulating as `pending` and drain once the workflows are active again.
