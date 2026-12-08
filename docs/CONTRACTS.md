# LendLoop — Wave 0 contracts and file ownership

Source of truth for behaviour: `openspec/changes/add-lendloop-mvp/` (proposal, design D1–D22, specs/*, tasks).
This file indexes the **frozen code contracts** and says **who may edit what** during the parallel build.

## 1. Frozen contracts (Opus only — never edit in a Wave 1 branch)

| Contract | File | What it fixes |
|---|---|---|
| Data model | `convex/schema.ts` | 13 tables; every tenant index starts with `tenantId` (D4) |
| Components | `convex/convex.config.ts` | rate limiter + aggregates `loansByStatus`, `activeTools`, `membershipsByStatus`, `outboxByStatus` |
| Function builders | `convex/lib/functions.ts` | `mutation`/`internalMutation` wrapped with aggregate triggers. **Always import builders from here** (CI: `npm run check:contracts`) |
| Counters | `convex/lib/counters.ts` | aggregates + triggers (D18) — counts update automatically on every write |
| Errors | `convex/lib/errors.ts` | `ConvexError<{code,message,field?}>`; codes UNAUTHENTICATED, FORBIDDEN, NOT_FOUND, INVALID_INPUT, CONFLICT, RATE_LIMITED; `readAppError` for UI |
| Validators & limits | `convex/lib/validators.ts` | enums, `LIMITS`, `RATE_LIMITS` |
| Dates | `convex/lib/dates.ts` | UTC `YYYY-MM-DD`; `validateLoanRange`, `overlaps`, `isOverdue` (implemented) |
| Wire contracts | `convex/lib/contracts.ts` | headers, HMAC window, outbox backoff, HTTP paths, n8n payloads, idempotency key builders, env names |
| Return shapes | `convex/lib/views.ts` | every DTO the UI receives (only `vUserSearchRow` contains an email) |
| Audit | `convex/lib/audit.ts` | `writeAudit` (implemented) |
| Rate limiter | `convex/lib/rateLimits.ts` | `rateLimiter` with `loanRequest`, `chatSend`, `inviteRedeem` |
| Auth choke point | `convex/lib/auth.ts` | signatures (body: auth-roles) |
| HMAC | `convex/lib/hmac.ts` | signatures + `canonicalString` (body: integration-backend) |
| Cross-module helpers | `convex/lib/helpers.ts` | re-exports; bodies in `convex/model/*` (see §2) |
| Public API | every `convex/*.ts` module | function names, args validators and `returns` validators are frozen. Implement the handler only |
| Admin API | `convex/admin.ts` | delegates to `convex/model/admin*.ts` |
| HTTP routes | `convex/http.ts`, `convex/crons.ts`, `convex/auth.config.ts` | routes, 10-min outbox sweep, Clerk issuer |
| Web shell | `proxy.ts`, `app/layout.tsx`, `app/n/[slug]/(app)/layout.tsx`, `components/app/**`, `components/providers/**`, `components/ui/**` | providers, tenant gate, app shell, shared primitives |
| Test harness | `tests/convex/harness.ts`, `vitest.config.mts`, `scripts/check-contracts.mjs` | `makeT()` registers all components; `asUser(t, user)` |
| Tooling | `package.json`, `package-lock.json`, `eslint.config.mjs`, `tsconfig.json`, `.github/**` | **No new dependencies** in Wave 1 — ask in your report |

A frozen contract that is wrong is **reported**, not changed: put it under "Contract issues" in the final report and work around it locally.

## 2. Wave 1 ownership (one agent per file; tests in the agent's own folder)

| # | Agent | Tasks | Owns (create/edit only these) |
|---|---|---|---|
| 2 | auth-roles | 2.1–2.5 | `convex/lib/auth.ts` (bodies), `convex/users.ts`, `convex/platform.ts`, `convex/members.ts`, `convex/clerkWebhook.ts`, `convex/model/membership.ts`, `convex/model/adminAudit.ts`, `tests/convex/auth-roles/**` |
| 3 | tenancy | 3.1–3.3 | `convex/tenants.ts`, `convex/invites.ts`, `tests/convex/tenancy/**` |
| 4 | tools | 4.1–4.3 | `convex/tools.ts`, `convex/model/toolLifecycle.ts`, `convex/model/adminTools.ts`, `tests/convex/tools/**` |
| 5 | loans | 5.1–5.4 | `convex/loans.ts`, `convex/model/loanLifecycle.ts`, `convex/model/adminLoans.ts`, `tests/convex/loans/**` |
| 6 | integration-backend | 6.1–6.5 | `convex/lib/hmac.ts` (bodies), `convex/outbox.ts`, `convex/automation.ts`, `convex/n8nHttp.ts`, `convex/model/loanEvents.ts`, `convex/model/adminAutomation.ts`, `tests/fixtures/hmac-vectors.json`, `tests/convex/integration/**` |
| 7 | chat-backend | 7.1–7.5 | `convex/chat.ts`, `convex/model/chatThreads.ts`, `tests/convex/chat/**` |
| 8 | dashboard-backend | 8.1–8.2 | `convex/dashboard.ts`, `tests/convex/dashboard/**` (aggregates themselves are frozen in `lib/counters.ts`) |
| 9 | n8n | 9.1–9.6 | `docker-compose.yml`, `n8n/**` (workflows, `lib/sign.js` + tests, `.env.example`), `.github/workflows/n8n.yml` |
| 10 | ui-public-tenancy | 10.1–10.3 | `app/page.tsx`, `app/n/[slug]/page.tsx`, `app/join/**`, `components/tenancy/**`, `next.config.ts` (headers/CSP only), `tests/ui/tenancy/**` |
| 11 | ui-lending | 11.1–11.3 | `app/n/[slug]/(app)/{tools,my-listings,my-requests,incoming}/**`, `components/lending/**`, `tests/ui/lending/**` |
| 12 | ui-admin-roles-dashboard | 12.1–12.5 | `app/n/[slug]/(app)/{dashboard,admin}/**`, `app/platform/**`, `components/admin/**`, `components/dashboard/**`, `components/platform/**`, `components/loans/**`, `tests/ui/admin/**` |
| 13 | ui-chat | 13.1–13.3 | `app/n/[slug]/(app)/chat/**`, `components/chat/**`, `tests/ui/chat/**` |
| 14 | e2e-harness | 14.1–14.4 | `convex/seed.ts`, `tests/convex/matrix/**`, `e2e/**`, `playwright.config.ts`, `scripts/verify-integration.sh` |
| 15 | docs | 15.1–15.3 | `README.md`, `docs/SECURITY.md`, `docs/PRODUCTION.md`, `docs/diagrams/**` |

### Cross-agent seams (frozen signatures, one owner each)

| Seam | Signature lives in | Body owner | Callers |
|---|---|---|---|
| `requireUser / requireMember / requireTenantAdmin / requirePlatformAdmin / loadTool / loadLoanAs / loadConversationAs` | `lib/auth.ts` | auth-roles | every backend agent |
| `enqueueLoanEvent` | `model/loanEvents.ts` via `lib/helpers.ts` | integration-backend | loans, tools |
| `createLoanThread`, `closeLoanThread`, `ensureChannel` | `model/chatThreads.ts` | chat-backend | loans, tools, tenancy |
| `withdrawTool` | `model/toolLifecycle.ts` | tools | auth-roles (`withdrawMember`), admin.removeListing |
| `cancelPendingRequestsOf` | `model/loanLifecycle.ts` | loans | auth-roles (`withdrawMember`) |
| `withdrawMember` | `model/membership.ts` | auth-roles | users.removeFromClerk, members.remove/leave |
| `<NeighbourhoodSwitcher currentSlug>` | `components/tenancy/neighbourhood-switcher.tsx` | ui-public-tenancy | app shell |
| `<UnreadBadge tenantId>` | `components/chat/unread-badge.tsx` | ui-chat | app shell |
| `<LoanActivity tenantId loanId>` | `components/loans/loan-activity.tsx` | ui-admin-roles-dashboard | ui-lending, admin loans |
| Chat deep link | `` `${useTenant().href("/chat")}?c=${conversationId}` `` | ui-chat reads `?c=` | ui-lending ("Open chat") |
| HMAC vectors | `tests/fixtures/hmac-vectors.json` | integration-backend | n8n (`n8n/lib/sign.js` must match) |

Because seams are developed in parallel, **unit-test your module against the contract, not the other agent's body**: insert fixture rows with `t.run(ctx => ctx.db.insert(...))`, and where your code calls a seam that is still a stub, assert the behaviour you own (Wave 2 runs the full cross-module suite after merging). Never re-implement another agent's seam locally.

## 3. Rules every Wave 1 agent follows

1. Read first: `convex/_generated/ai/guidelines.md`, this file, design.md, your spec files, and (UI) `node_modules/next/dist/docs/` for Next 16 APIs (`proxy.ts`, async `params`, `PageProps`/`LayoutProps`, Cache Components: wrap request-bound/client-auth trees in `<Suspense>`).
2. Every public query/mutation: first statement is a `lib/auth.ts` helper. Tenant args are re-checked server-side; never trust `ownerId`/`userId` from args for ownership.
3. Reads use `withIndex` on a `tenantId`-prefixed index and are bounded (`take`, `paginate`); no `.filter` scans, no `.collect()` on unbounded sets.
4. Errors only via `lib/errors.ts`. Foreign/invisible → NOT_FOUND (never leak existence).
5. Every state change writes `writeAudit`. No emails, tokens or message bodies in audit metadata, logs or n8n payloads.
6. UI: data through `useQuery(api.x.y, …)`; mutations only through `useAppMutation`; tenant id only from `useTenant()`; lists use `LoadingList`/`EmptyState`/`ErrorState`; destructive actions use `ConfirmDialog`; user content is rendered as text (`dangerouslySetInnerHTML` is banned). shadcn here is Base UI: compose with the `render` prop, not `asChild`.
7. Done = `npm run typecheck`, `npm run lint` (0 errors), `npm run check:contracts`, `npm test` all pass, and your OpenSpec task checkboxes are ticked in `tasks.md`. Commit on your branch only.
