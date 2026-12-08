# Tasks

> Execution model (design.md D14): Group 1 = Wave 0 (Opus). Groups 2–15 = Wave 1, one Sonnet agent per group, **14 in parallel**, each in its own worktree and owning only its files. Group 16 = Wave 2 (Opus integration). Group 17 = Wave 3 (review and fix).

## 1. Scaffold and frozen contracts (Wave 0, Opus)

- [x] 1.1 Run `git init`. Scaffold Next.js (App Router, TS strict), Tailwind, shadcn/ui, `convex`, `@clerk/nextjs`, `convex-test`, `vitest`, `@edge-runtime/vm`, Playwright, `@convex-dev/rate-limiter` and `@convex-dev/aggregate`. Verify: `npm run build` and `npm run typecheck` pass.
- [x] 1.2 Write `convex/schema.ts` exactly as specified in design D4, with every index starting with `tenantId`, and register the aggregate and rate-limiter components in `convex.config.ts`. Verify: `npx convex codegen` succeeds.
- [x] 1.3 Write the contract modules: `lib/errors.ts`, `lib/validators.ts`, `lib/dates.ts`, `lib/contracts.ts` (n8n payload types), plus `lib/auth.ts`, `lib/hmac.ts`, `lib/audit.ts` and `lib/counters.ts` as signatures only. Verify: typecheck passes.
- [x] 1.4 Create typed stubs for every public and internal function in design D3, with final validators and return types. Verify: typecheck passes, and `api` exposes every function.
- [x] 1.5 Create the route skeleton from design D11, the tenant layout (slug → `tenantId` context), the app shell (neighbourhood switcher slot, unread-badge slot) and shared UI primitives (StatusBadge, EmptyState, ErrorState, LoadingList, ConfirmDialog, toasts). Verify: every route renders a placeholder.
- [x] 1.6 Create CI with typecheck, lint, vitest, gitleaks and `npm audit --audit-level=high`. Add `.gitignore`, `.env.example` (variable names only) and a PR template. Verify: the CI steps pass locally.
- [x] 1.7 Write `docs/CONTRACTS.md`, which indexes the contracts and lists each agent's file ownership. Commit as the Wave 0 baseline. Verify: the baseline commit exists, and `openspec validate add-lendloop-mvp --strict` passes.

## 2. Auth and role management backend (agent: auth-roles)

- [ ] 2.1 Implement `lib/auth.ts` per design D2: `requireUser`, `requirePlatformAdmin`, `requireMember` (platform-admin oversight is audited), `requireTenantAdmin`, `loadTool`, `loadLoanAs` and `loadConversationAs`. Verify: unit tests cover NOT_FOUND for a foreign tenant and FORBIDDEN for a role that's too low.
- [ ] 2.2 Implement `users.me` and `users.ensure`, internal `users.upsertFromClerk`, and `/clerk-webhook` with Svix. Verify: tests show the role and memberships are never touched, and a bad signature gets 401.
- [ ] 2.3 Implement `platform.bootstrap` (internal, `PLATFORM_ADMIN_EMAILS`), `platform.setPlatformAdmin`, `platform.assignTenantAdmin`, `platform.searchUsers` and `platform.listTenants`, all audited. Verify: spec `role-management` scenarios pass as tests, including that the last platform admin can't be removed.
- [ ] 2.4 Implement `members.list`, `approve`, `reject`, `remove`, `setRole`, `setTrustedLender` and `leave`, with the lock-out guards and the removal side effects (listings withdrawn, pending requests cancelled), all audited. Verify: tests for the last-admin guards, removal effects, and immediate loss of access.
- [ ] 2.5 Implement `admin.auditLog`, scoped per tenant and also available to platform admins. Verify: a test shows a tenant admin sees only their own tenant's entries.

## 3. Tenancy backend (agent: tenancy)

- [ ] 3.1 Implement `tenants.create`, `rename` and `setPublicCatalog` (platform admin), plus `bySlug` (members only, or anyone when the catalog is public) and `myMemberships`, with `users.lastTenantId` updated on switch. Verify: spec `tenancy` neighbourhood scenarios pass as tests.
- [ ] 3.2 Implement invites per design D16: `create` (returns the token once and stores only its hash), `revoke`, `list` and `redeem` (expiry, uses, approval, already-a-member, rate limit, generic errors). Verify: tests for every invite scenario, plus a check that no plaintext token is stored.
- [ ] 3.3 Implement `tenants.listPublicTools`: tools only from neighbourhoods with the public catalog on, exactly `{name, category}`, `take(200)`. Verify: spec `public-catalog` scenarios pass as tests, including that private neighbourhoods are excluded.

## 4. Tool listings backend (agent: tools)

- [ ] 4.1 Implement `tools.create` and `update` inside the tenant (`tenantId` and `ownerId` taken from the context, never from arguments), with validation, audit entries and counter updates. Verify: spec `tool-listings` create and edit scenarios pass as tests.
- [ ] 4.2 Implement `tools.remove`: soft delete, CONFLICT while an approved loan is unreturned, auto-decline of pending requests through the outbox, and counters. Verify: tests.
- [ ] 4.3 Implement `tools.list` (availability, owner first name, per-membership Trusted Lender badge, category filter, no email) and `listMine`. Verify: tests for the availability statuses, that trust doesn't carry across neighbourhoods, and that no email key appears.

## 5. Lending backend (agent: loans)

- [ ] 5.1 Implement `loans.request`: membership check, date rules, rate limit, one pending request per tool, outbox `loan.requested` (including the neighbourhood name), audit, counters, and loan-thread creation through the chat contract. Verify: spec `tool-lending` request scenarios pass as tests.
- [ ] 5.2 Implement the transitions (`approve` with the overlap check, `decline`, `cancel`, `markReturned`) from one transition table, with outbox events, audit entries and counters, and loan threads made read-only when a loan closes. Verify: tests cover every legal and illegal transition, recipients and read-only threads.
- [ ] 5.3 Add a concurrency test: two overlapping approvals run in parallel. Verify: exactly one succeeds, across 20 runs.
- [ ] 5.4 Implement `listMyRequests` and `listIncoming` (tenant-scoped), `activity`, and internal `listOverdueInternal` (cross-tenant, leaves out loans with a `sent` reminder today, limited to 200). Verify: tests for the overdue boundaries.

## 6. Integration backend (agent: integration-backend)

- [ ] 6.1 Implement `lib/hmac.ts` and the shared vectors in `tests/fixtures/hmac-vectors.json`. Verify: tests for a valid request, tampering, the wrong path, a stale timestamp, missing headers and the wrong-direction secret.
- [ ] 6.2 Implement the outbox: `enqueue`, `deliver`, `recordResult`, the backoff, the `failed` state, delivery mirroring, the `sweep` cron and the failed-row counter. Verify: fake-timer tests for a recovery and for exhaustion.
- [ ] 6.3 Implement `automation.recordEvent` and `recordWorkflowError` (redaction, tenant resolved from the loan). Verify: tests for created, duplicate, upgrade and redaction.
- [ ] 6.4 Implement the `http.ts` routes for overdue loans, automation events and workflow errors, with signature checks and the idempotency header check. Verify: httpAction tests for 401, 400 and 200 created or duplicate.
- [ ] 6.5 Implement `admin.listFailedAutomation` (tenant-scoped, or everything for platform admins) and `requeueOutbox`. Verify: tests for scoping and requeue.

## 7. Chat backend (agent: chat-backend)

- [ ] 7.1 Implement the conversation access rules per spec `realtime-chat` and design D17: loan threads, channels (participation derived from membership) and DMs (`openDm` by `dmKey`). Verify: tests that outsiders, removed members and admins without a report all get NOT_FOUND.
- [ ] 7.2 Implement `send` (trim, 1–2000 characters, rate limit 30/min, block check, read-only check, `lastMessageAt`) and `messages` (paginated, with server-side replacement of hidden and deleted bodies). Verify: tests for every content-rule scenario, and that hidden text never appears in query output.
- [ ] 7.3 Implement `markRead`, `listConversations` (with unread counts capped at 99) and `unreadTotal`. Verify: tests for the unread scenarios.
- [ ] 7.4 Implement `block`, `unblock`, `report`, `deleteOwn`, `listReported` and `hide`, all audited. Verify: tests for the moderation scenarios, and that a report unlocks admin access to the DM.
- [ ] 7.5 Add a test that sends messages and confirms that no outbox row and no outbound fetch is created. Verify: the test passes.

## 8. Dashboard backend (agent: dashboard-backend)

- [ ] 8.1 Implement `lib/counters.ts` (TableAggregate keyed by `[tenantId, …]`) and internal `counters.rebuild`. Verify: a property test runs randomised operations and then checks the counters against a full recount.
- [ ] 8.2 Implement `dashboard.tenant` and `dashboard.platform` (figures as in spec `admin-dashboard`, counts only). Verify: tests for the figure scenarios and for FORBIDDEN, plus a performance test on a seeded tenant with 10,000 loans that finishes in under 1 second.

## 9. n8n workflows and local infra (agent: n8n)

- [ ] 9.1 Write `docker-compose.yml` with **`n8nio/n8n:2.49.9`**, pinned Postgres and Mailpit tags, `N8N_ENCRYPTION_KEY`, the task-runner settings from design D19, execution retention, and secrets from `.env`. Verify: the containers are healthy, and a startup check workflow confirms the Code node can `require('crypto')` and read both secrets (otherwise apply the D19 fallback).
- [ ] 9.2 Write `n8n/lib/sign.js` and its unit test against the shared vectors. Verify: its output matches `lib/hmac.ts`.
- [ ] 9.3 Build `request-notification.json` (verify → 202 → Switch → compose with the neighbourhood name → mock or SMTP → write-back `notify:<eventId>`, with retries and `errorWorkflow`). Verify: a signed curl gets 202 plus a log entry, and an unsigned curl gets 401.
- [ ] 9.4 Build `overdue-reminders.json` (09:00 UTC plus manual trigger → signed GET → send → write-back `reminder:<loanId>:<date>`). Verify: running it twice on the same day records one reminder.
- [ ] 9.5 Build `error-handler.json` (Error Trigger → redact → signed POST). Verify: a forced failure creates exactly one record.
- [ ] 9.6 Add the CI snippet-diff check and a gitleaks scan of `n8n/workflows/`. Verify: both pass.

## 10. Public, tenancy and onboarding UI (agent: ui-public-tenancy)

- [x] 10.1 Build the landing page (brand, tagline, public tools, the sign-in button or "Open LendLoop" link) and the `/n/[slug]` public catalog, where a private neighbourhood looks the same as an unknown slug. Verify: Playwright smoke tests.
- [x] 10.2 Build the neighbourhood switcher, the `/join` page for users with no membership, `/join/[token]` redemption (success, pending and invalid states), and a "Leave neighbourhood" action. Verify: component tests and the e2e join flow.
- [x] 10.3 Review the Wave 0 `proxy.ts` route protection and providers, and add the security headers and CSP in `next.config.ts`. Verify: anonymous access to app routes redirects to sign-in, and `curl -I` shows the headers.

## 11. Lending UI (agent: ui-lending)

- [ ] 11.1 Build `/n/[slug]/tools`: grid with availability and Trusted Lender badges, category filter, and a request dialog with date validation. Verify: component tests.
- [ ] 11.2 Build `/n/[slug]/my-listings` with create, edit and delete forms, empty state and toasts. Verify: component tests.
- [ ] 11.3 Build `/n/[slug]/my-requests` and `/n/[slug]/incoming` with actions, an activity slot and an "Open chat" link to each loan's thread. Verify: component tests.

## 12. Admin, roles and dashboard UI (agent: ui-admin-roles-dashboard)

- [ ] 12.1 Build the neighbourhood dashboard (live figures, drill-down links). Verify: a component test with fixtures, and the live update shown in an e2e run.
- [ ] 12.2 Build the Members page: role change with confirmation, Trusted Lender toggle, approve or reject pending members, remove, invites management (create, which shows the token once, list, revoke), and lock-out errors shown as toasts. Verify: component tests.
- [ ] 12.3 Build the admin loans view, remove listing, the automation-failures panel with requeue, and the audit log view. Verify: component tests.
- [ ] 12.4 Build `/platform`: neighbourhood list and creation, assign a neighbourhood admin, platform-admin grant and revoke with user search, the platform dashboard, and per-neighbourhood oversight links. Verify: component tests; a non-platform-admin sees no data.
- [ ] 12.5 Build the `LoanActivity` component (relative times) and use it in every loan view. Verify: a unit test of the formatter.

## 13. Chat UI (agent: ui-chat)

- [ ] 13.1 Build `/n/[slug]/chat`: conversation list (channel, loan threads, DMs) with unread badges, and a total unread badge in the navigation. Verify: component tests.
- [ ] 13.2 Build the conversation view: paginated live messages rendered as text only, a composer with length counter, rate-limit and read-only states, and "Message removed" or "Message deleted" placeholders. Verify: component tests, plus an XSS test showing a markup payload is displayed as literal text.
- [ ] 13.3 Add message actions (delete own, report, which explains that admins can then read the conversation; block or unblock in DMs) and an admin moderation queue (reported messages, hide). Verify: component tests.

## 14. Test harness and e2e (agent: e2e-harness)

- [ ] 14.1 Build the RBAC matrix plus a **tenant-isolation matrix** generated from `api`, which calls every tenant-scoped function with identifiers from a foreign tenant. Verify: it runs green on the merged backend in Group 16.
- [ ] 14.2 Write the idempotent dev-only seed script: 2 neighbourhoods, a platform admin, tenant admins, members, tools, loans in every status (including overdue), and chat data. Verify: running it twice changes nothing.
- [ ] 14.3 Write the Playwright suites: the lending flow, the join flow by invite, role changes taking effect live, and **two-browser live chat** (message within 2 seconds, unread badge). Verify: they pass locally.
- [ ] 14.4 Write `scripts/verify-integration.sh` (signed and unsigned calls to every route, a double reminder run). Verify: it exits 0.

## 15. Documentation (agent: docs)

- [ ] 15.1 Write the README: overview, architecture diagram (web ↔ Convex ↔ n8n, tenancy model), local setup (including platform bootstrap → first neighbourhood → invite), env var table, the pinned versions, and an acceptance checklist mapping each spec requirement to its test. Verify: a fresh-clone dry run.
- [ ] 15.2 Write `docs/SECURITY.md` (threat model, data minimisation and SOC 2 mapping from design D20–D22). Verify: every control points to a file or test.
- [ ] 15.3 Write `docs/PRODUCTION.md`: secret manager and rotation, n8n queue mode and the upgrade policy for the pinned version, dedupe, monitoring, backups and retention (including chat retention), per-user timezones, admin SSO and MFA, the SOC 2 organisational controls, and pen-testing. Verify: owner review.

## 16. Integration and consistency (Wave 2, Opus)

- [ ] 16.1 Merge in the order 2→3→6→4→5→7→8→10→11→12→13→9→14→15, running typecheck, lint and vitest after each merge. Verify: green after every merge.
- [ ] 16.2 Do a consistency pass: every exported function starts with a D2 helper (checked with grep), every tenant-scoped query uses a `tenantId`-prefixed index, error shapes are uniform, no stubs remain, payloads match the contracts, and the docs match the code. Verify: a checklist recorded in the PR description.
- [ ] 16.3 Bring up the full stack and run the RBAC and isolation matrices, `verify-integration.sh` and Playwright. Verify: all pass, and an n8n execution and a Mailpit email can be seen.
- [ ] 16.4 Run the failure drills: an n8n outage (retries, then `failed`, then requeue), a broken node (the error workflow records it), and a demoted admin losing access live. Verify: each outcome can be seen in the app.

## 17. Review and hardening (Wave 3)

- [ ] 17.1 Run the parallel reviews: `ecc:security-reviewer`, `ecc:typescript-reviewer`, and a spec-coverage auditor that maps every requirement and scenario to a test. Verify: the findings are collected.
- [ ] 17.2 Opus adversarially verifies each CRITICAL or HIGH finding; parallel Sonnet fix agents address the confirmed ones. Verify: none remain open, and every gate is green.
- [ ] 17.3 Run the final gate: `openspec validate add-lendloop-mvp --strict`, all tests, the integration script and e2e. Verify: everything passes, and the README checklist is complete.

## Workflow follow-up

- Archive the change with `openspec archive add-lendloop-mvp` after the owner accepts the build.
