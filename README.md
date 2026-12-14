# LendLoop

A neighbourhood tool-lending app. Neighbours list tools they own, request to borrow them for a date range, chat in real time, and get email notifications and overdue reminders through a self-hosted n8n automation. Every neighbourhood is an isolated tenant; platform admins run the whole deployment and neighbourhood admins run their own.

Stack: Next.js 16 (App Router, `proxy.ts`), Clerk (identity only), Convex (database, functions, realtime), n8n (notifications and reminders), TypeScript.

> Compliance status: LendLoop is **designed to** the SOC 2 Trust Services Criteria. It is **not certified** and has not been audited. See [docs/SECURITY.md](docs/SECURITY.md) and [docs/PRODUCTION.md](docs/PRODUCTION.md).

Source of truth for behaviour is OpenSpec: `openspec/changes/add-lendloop-mvp/` (`proposal.md`, `design.md` D1-D22, `specs/*/spec.md`, `tasks.md`). File ownership and frozen contracts: [docs/CONTRACTS.md](docs/CONTRACTS.md).

## Architecture

The same diagram lives in [docs/diagrams/architecture.mmd](docs/diagrams/architecture.mmd).

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js 16 app<br/>React 19, Clerk UI]
  end
  subgraph Server[Next.js server]
    PX[proxy.ts<br/>route protection + CSP]
  end
  CK[Clerk<br/>identity + JWT template convex]
  subgraph Convex[Convex deployment - one shared schema]
    FN[Public queries/mutations<br/>D2 auth choke point]
    DB[(13 tables<br/>tenantId-prefixed indexes)]
    OB[(outbox)]
    DLV[outbox.deliver action<br/>HMAC sign, 10 s timeout]
    HTTP[HTTP routes<br/>/clerk-webhook, /n8n/*]
    CR[cron outbox.sweep 10 min]
  end
  subgraph N8N[n8n 2.49.9 self-hosted, Docker]
    W1[request-notification webhook]
    W2[overdue-reminders schedule]
    W3[error workflow]
  end
  MP[Mailpit / SMTP]
  UI -->|HTTPS| PX
  UI <-->|WebSocket live queries + JWT| FN
  UI -->|sign-in| CK
  CK -->|JWT| FN
  CK -->|Svix-signed webhook| HTTP
  FN --> DB
  FN -->|same transaction| OB
  OB --> DLV
  CR --> DLV
  DLV -->|signed POST, N8N_INBOUND_SECRET| W1
  W2 -->|signed GET /n8n/overdue-loans| HTTP
  W1 -->|signed write-back, CONVEX_INBOUND_SECRET| HTTP
  W2 -->|signed write-back| HTTP
  W3 -->|signed workflow-error| HTTP
  HTTP --> FN
  W1 --> MP
  W2 --> MP
```

### Tenancy model

- One Convex deployment, one shared schema (D15). Every tenant-scoped row carries `tenantId`, and every tenant index starts with `tenantId` (D4).
- Roles live only in Convex (D1): `users.platformAdmin`, and `memberships.role` / `trustedLender` / `status`. Clerk supplies identity only.
- Every public function starts with a helper from `convex/lib/auth.ts` (`requireUser`, `requireMember`, `requireTenantAdmin`, `requirePlatformAdmin`, `loadTool`, `loadLoanAs`, `loadConversationAs`). A resource that is missing, foreign or invisible returns `NOT_FOUND`; a role that is too low returns `FORBIDDEN` (D2).
- The URL slug (`/n/[slug]`) is resolved to a `tenantId` once, by `tenants.bySlug`, which only answers members (or anyone when the public catalog is on).

### Convex to n8n

Loan mutations write an `outbox` row in the same transaction (D6). `outbox.deliver` signs and POSTs it (HMAC-SHA256, D7), retries at 1m, 5m, 30m, 2h, 6h, then marks it `failed`; a 10-minute cron sweeps stuck rows. n8n answers 202 early (D9), then writes the outcome back with an idempotency key (D8). Daily, n8n calls the signed `GET /n8n/overdue-loans` and sends one reminder per loan per day. Chat never leaves the app.

## File layout

Authoritative ownership table: [docs/CONTRACTS.md](docs/CONTRACTS.md) section 2.

| Path | Contents |
|---|---|
| `convex/schema.ts` | 13 tables, `tenantId`-prefixed indexes |
| `convex/lib/` | frozen contracts: `auth.ts`, `functions.ts` (mutation builders with aggregate triggers), `counters.ts`, `errors.ts`, `validators.ts` (`LIMITS`, `RATE_LIMITS`), `dates.ts`, `contracts.ts` (wire shapes, env names), `views.ts` (DTOs), `audit.ts`, `hmac.ts`, `rateLimits.ts`, `helpers.ts` |
| `convex/model/` | shared business logic: `membership`, `toolLifecycle`, `loanLifecycle`, `loanEvents`, `chatThreads`, `admin*` |
| `convex/*.ts` | public API modules: `users`, `tenants`, `invites`, `members`, `platform`, `tools`, `loans`, `chat`, `dashboard`, `admin`; internal and HTTP: `outbox`, `automation`, `n8nHttp`, `clerkWebhook`, `http`, `crons`, `seed` |
| `proxy.ts`, `app/` | Next.js 16 route protection and pages (`/`, `/n/[slug]`, `/n/[slug]/(app)/...`, `/platform`, `/join/[token]`) |
| `components/` | `ui` (Base UI shadcn primitives), `app` (shell), `tenancy`, `lending`, `admin`, `dashboard`, `platform`, `loans`, `chat`, `providers` |
| `docker-compose.yml`, `n8n/` | n8n, Postgres, Mailpit; workflows and `n8n/lib/sign.js` |
| `tests/convex/<agent>/` | backend tests (`convex-test` + vitest); `tests/convex/harness.ts` provides `makeT()` and `asUser()` |
| `tests/ui/`, `e2e/` | component tests and Playwright |
| `scripts/` | `check-contracts.mjs`, `verify-integration.sh` |
| `openspec/changes/add-lendloop-mvp/` | proposal, design, specs, tasks |
| `docs/` | `CONTRACTS.md`, `SECURITY.md`, `PRODUCTION.md`, `diagrams/` |

Some paths (`docker-compose.yml`, `n8n/`, `e2e/`, several UI folders) are produced by other build agents and appear after integration.

## Pinned versions

| Component | Version | Source |
|---|---|---|
| Node.js | 22 LTS (types `@types/node ^22`) | `package.json` |
| Next.js | 16.5.1 (exact) | `package.json` |
| React / React DOM | 19.3.1 (exact) | `package.json` |
| `@clerk/nextjs` | ^7.12.3 | `package.json` |
| `convex` | ^1.51.1 | `package.json` |
| `@convex-dev/aggregate` / `rate-limiter` | ^0.4.0 / ^0.4.3 | `package.json` |
| `convex-helpers` | ^0.1.128 | `package.json` |
| `svix` | ^2.11.2 | `package.json` |
| Tailwind CSS | 4.3.3 (exact) | `package.json` |
| TypeScript / vitest / convex-test | ^5 / ^5.1.2 / ^0.0.76 | `package.json` |
| Playwright | ^1.65.2 | `package.json` |
| n8n | `n8nio/n8n:2.49.9` (npm `stable` on 2026-12-08) | design D19, `docker-compose.yml` |
| Postgres, Mailpit images | exact tags chosen and recorded in `docker-compose.yml` | task 9.1 |

`package-lock.json` is committed; install with `npm ci`. No dependency is added without owner approval.

## Local setup

Prerequisites: Node 22, Docker, a Clerk application, a Convex account. Secrets are entered by you and never committed.

1. Install: `npm ci`.
2. Clerk: create an application, then a JWT template named `convex`. Note the issuer domain.
3. Convex: run `npx convex dev` once (interactive login; creates the dev deployment and `.env.local`). Then set the Convex environment variables below, for example `npx convex env set N8N_WEBHOOK_URL <url>`.
4. Clerk webhook: point a Clerk webhook (user created, updated, deleted) at `<convex-site-url>/clerk-webhook` and set `CLERK_WEBHOOK_SECRET`.
5. n8n: `docker compose up -d` (n8n 2.49.9, Postgres, Mailpit). Copy `n8n/.env.example` to `n8n/.env`, fill in both HMAC secrets (generate each with `openssl rand -hex 32`, one per direction) and the Convex site URL. Import the three workflows from `n8n/` and activate them. Mailpit UI: http://localhost:8025.
6. Frontend env: `.env.local` needs `NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`.
7. Run the app: `npm run dev`.
8. **Bootstrap the platform admin.** Put your email in `PLATFORM_ADMIN_EMAILS`, sign in once so your user exists, then run `npx convex run platform:bootstrap '{"email":"you@example.com"}'`. It only promotes allow-listed, existing users and is audited. Self-promotion through the app is impossible.
9. **First neighbourhood.** Open `/platform`, create a neighbourhood (slug and name), then assign its first admin.
10. **Invite.** As that admin open `/n/<slug>/admin`, create an invite (shown once, expires within 7 days), and open the `/join/<token>` link in another account. Approve the request if the invite requires approval.
11. Optional dev data: `npx convex run seed:run` (dev only).

### Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Convex deployment URL for the browser |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk publishable key |
| `CLERK_SECRET_KEY` | `.env.local` (server only) | Clerk server key |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex env | Issuer for `convex/auth.config.ts` |
| `CLERK_WEBHOOK_SECRET` | Convex env | Svix verification of `/clerk-webhook` |
| `PLATFORM_ADMIN_EMAILS` | Convex env | Allow-list for `platform:bootstrap` |
| `N8N_WEBHOOK_URL` | Convex env | Where `outbox.deliver` POSTs. **Must be `https://`** (redirects are not followed). `http://localhost` works only with `ALLOW_INSECURE_AUTOMATION_URL=1` (development) |
| `N8N_INBOUND_SECRET` | Convex env and n8n | Signs Convex to n8n requests |
| `CONVEX_INBOUND_SECRET` | Convex env and n8n | Signs n8n to Convex requests |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE`, `NODE_FUNCTION_ALLOW_BUILTIN=crypto` | n8n | Task-runner settings for the Code nodes (D19) |

The Convex-side names come from `convex/lib/contracts.ts` (`ENV`). The n8n and frontend names are defined by their owners and listed in `n8n/.env.example`; check it against this table after integration.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run typecheck` | `next typegen`, then `tsc` for the app and for `convex/` |
| `npm run lint` | ESLint (0 errors required) |
| `npm run check:contracts` | CI guard: mutation builders only from `convex/lib/functions.ts`; no `dangerouslySetInnerHTML`. `check:final` also fails on remaining stubs |
| `npm test` | vitest (convex-test backend suites, UI tests) |
| `npm run test:e2e` | Playwright |
| `npm run audit` | `npm audit --audit-level=high` |
| `npm run ci` | typecheck, lint, contracts, test, build |

## Acceptance checklist

Each OpenSpec capability maps to the test location that covers its scenarios. Tests are written by the owning agent under its folder; the "Primary tests" column names the folder (and an example file where one exists today). The RBAC and tenant-isolation matrices (task 14) cover every exported function. This table is a map, not a pass record: status comes from `npm test` and Playwright after integration (task 16).

| Capability (`specs/<name>/spec.md`) | Requirements | Primary tests |
|---|---|---|
| access-control | authenticated routes, server-side auth on every operation, user provisioning, server-controlled roles, bootstrap, membership and ownership enforcement, NOT_FOUND non-disclosure, admin-only ops, uniform errors | `tests/convex/auth-roles/` (`auth.test.ts`), `tests/convex/matrix/`, `e2e/` |
| tenancy | neighbourhoods, multi-membership, active context, invites, approve/reject/remove, leave, tenant isolation | `tests/convex/tenancy/`, `tests/convex/matrix/`, `tests/ui/tenancy/` |
| role-management | two-level roles, roles UIs, lock-out guards, bootstrap, audited and immediate role changes | `tests/convex/auth-roles/`, `tests/ui/admin/`, `e2e/` |
| tool-listings | scoped listings, create/edit/delete, withdraw declines pending, browse and filter, my listings, list states | `tests/convex/tools/` (`withdraw.test.ts`), `tests/ui/lending/` |
| tool-lending | one-neighbourhood loans, request, date range, one pending per borrower, rate limit, decisions, no overlap, cancel, return, state machine, views | `tests/convex/loans/` (`cancelPending.test.ts`), `tests/ui/lending/` |
| public-catalog | catalog respects settings, landing page, available tools only, name and category only, sign-in entry | `tests/convex/tenancy/` (`listPublicTools`), `tests/ui/tenancy/` |
| realtime-chat | conversation types, access, live delivery, content rules, read-only loan threads, unread, blocking, report and moderation, no outbound chat data | `tests/convex/chat/` (`threads.test.ts`), `tests/ui/chat/`, `e2e/` (two-browser) |
| admin-moderation | remove listing, all loans, trusted lender, audit trail | `tests/convex/tools/`, `tests/convex/loans/`, `tests/convex/auth-roles/` |
| admin-dashboard | tenant and platform dashboards, live updates, drill-down, minimisation, performance | `tests/convex/dashboard/`, `tests/ui/admin/` |
| loan-notifications | atomic event emit, recipients, minimal payload, signed delivery, mock and email channels, outcome write-back, duplicates | `tests/convex/integration/` (`loanEvents.test.ts`), n8n tests, `scripts/verify-integration.sh` |
| overdue-reminders | daily run, overdue endpoint, one reminder per loan per day, idempotent write-back, failures recorded | `tests/convex/integration/`, `scripts/verify-integration.sh` |
| automation-observability | retries with backoff, sweep, error workflow, redaction, admin failure view, per-loan activity | `tests/convex/integration/`, `tests/ui/admin/` |
| visual-design (change `refine-design-and-onboarding`) | design tokens from `DESIGN.md`, Noto Sans, AA accent, shared shell and page headers, grouped admin nav | `tests/ui/` (shell and landing), `e2e/` (accessible names unchanged) |
| onboarding-tour (change `refine-design-and-onboarding`) | first-run tour, admin-only step, completion stored per user, keyboard and screen-reader support, replay from help | `tests/convex/auth-roles/tour.test.ts`, `tests/ui/app/tour.test.tsx`, `e2e/onboarding.spec.ts` |
| neighbourhood-requests (change `add-neighbourhood-requests`) | request a neighbourhood, one pending per user, rate limit, platform-admin approve/reject, requester becomes admin, withdraw, deletion scrub | `tests/convex/tenancy/tenantRequests.test.ts`, `tests/convex/matrix/`, `tests/ui/tenancy/start-neighbourhood.test.tsx`, `tests/ui/admin/requests-panel.test.tsx` |
| integration-security | HMAC signing, replay window, constant-time compare, per-direction secrets, idempotency key, no committed secrets, security headers | `tests/convex/integration/`, `tests/fixtures/hmac-vectors.json`, `n8n/lib/sign.js` tests, CI secret scan, `tests/ui/tenancy/` (headers) |

Cross-cutting: counters equal a full recount after randomised operations (D18) in `tests/convex/dashboard/`; the isolation matrix calls every tenant-scoped function with foreign identifiers (D13) in `tests/convex/matrix/`.

## Documentation

- [docs/SECURITY.md](docs/SECURITY.md): threat model, data minimisation, SOC 2 mapping with control-to-code pointers.
- [docs/PRODUCTION.md](docs/PRODUCTION.md): what is required before real users, including the SOC 2 organisational controls that code cannot provide.
- [docs/CONTRACTS.md](docs/CONTRACTS.md): frozen contracts and file ownership for the multi-agent build.
- [DESIGN.md](DESIGN.md): the visual design system (tokens, type, components). Derived from the getdesign `airbnb` template (visual system only), with Noto Sans and an accent tuned for WCAG AA.

## Live deployment

Production runs at **https://lendloop.prix0007.dev**. It runs on Fly.io (web and n8n), Convex Cloud and Clerk. The launch steps are in [docs/PRODUCTION.md](docs/PRODUCTION.md#14-web-app-on-flyio-mvp-production), and the DNS for the subdomain is in [section 12](docs/PRODUCTION.md#12-custom-subdomain-lendloopprix0007dev).

## License

[MIT](LICENSE) © 2026 Prince Anuragi ([prix0007.dev](https://prix0007.dev))
