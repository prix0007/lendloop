# Proposal

## Why

LendLoop does not exist yet: the repository holds only the take-home brief (`PRD.md`). This change delivers the whole first version of a neighbourhood tool-lending board. Neighbours list tools, borrow from each other, and get automated notifications and reminders. The build has to be secure, auditable and designed to the SOC 2 Trust Services Criteria.

## What Changes

- **Multi-tenancy by neighbourhood:**
  - Every listing, loan, chat, audit entry and admin power belongs to one neighbourhood.
  - Users can belong to several neighbourhoods and switch between them.
  - Users join through invite links, which can optionally require approval.
  - Data from one neighbourhood is never visible from another.
- **Two levels of roles,** replacing the brief's flat admin/user model:
  - **Platform admin:** operators who create neighbourhoods and oversee every tenant.
  - **Neighbourhood admin and member:** the brief's admin and user, scoped to one neighbourhood.
- **Roles-management UI:** platform and neighbourhood admins assign and revoke roles, with guards and an audit entry for every change.
- **Admin dashboards:** a platform dashboard and a dashboard per neighbourhood, covering lending activity, overdue loans and automation health, updated live.
- **Real-time chat:** a thread on each loan, a channel per neighbourhood, and direct messages between members. Includes unread counts, blocking and admin moderation. Chat stays in the app; message text is never sent to the automation service.
- **Public landing page:** the brand, a tagline, a minimal list of available tools, and a sign-in entry point.
- **Authenticated lending app:**
  - list, edit and delete your own tools
  - request a tool for a date range
  - approve or decline requests for your tools
  - mark loans returned
  - views: all tools with availability and a category filter, My listings, My requests, Incoming requests
- **Neighbourhood roles `member` and `admin`,** enforced server-side; they are the brief's `user` and `admin`. Neighbourhood admins remove listings, view all loans, mark lenders as "Trusted Lender" and see automation failures, all within their own neighbourhood.
- **Loan-event notifications through n8n:** the backend sends signed webhooks, and n8n notifies the relevant user (a logged mock by default, email optional).
- **Daily overdue reminders through n8n:** a scheduled workflow pulls overdue loans from a signed endpoint, reminds each borrower and writes the result back idempotently.
- **Integration security and reliability:**
  - HMAC signing in both directions, with replay protection
  - secrets only in env vars or n8n credentials
  - idempotent write-backs
  - outbound retries with backoff
  - an n8n error workflow, with failures visible to admins
- **(Bonus) Per-loan activity**, e.g. "Reminder sent 2 days ago".
- **Deliverables:**
  - the repository
  - exported workflow JSON with no secrets
  - docker-compose for local n8n
  - a README (setup, env vars, architecture, security and data-minimisation decisions)
  - a production-readiness note
  - a security note with the threat model and SOC 2 control mapping

## Capabilities

### New Capabilities
- `tenancy`: neighbourhoods, membership in several of them, switching, invites, leaving or removal, and hard isolation between tenants.
- `role-management`: platform-level and neighbourhood-level roles, the UI to assign and revoke them, and the guards and audit trail around them.
- `admin-dashboard`: live operational dashboards for platform admins and for neighbourhood admins.
- `realtime-chat`: loan threads, neighbourhood channels and direct messages, delivered live, with unread state, blocking and moderation.
- `public-catalog`: the unauthenticated landing page and its minimal, PII-free list of available tools.
- `access-control`: authentication, enforcing the two-level roles and membership on the server, ownership rules, and the error contract.
- `tool-listings`: creating, editing, deleting and browsing tool listings, with availability status and a category filter.
- `tool-lending`: borrow requests, the loan lifecycle (approve, decline, cancel, return), overlap protection and the personal loan views.
- `admin-moderation`: admin removal of listings, the view of all loans, the Trusted Lender flag and the audit trail.
- `loan-notifications`: signed delivery of loan events to the automation service, and the notification sent to the right recipient.
- `overdue-reminders`: daily detection of overdue loans, borrower reminders and idempotent recording of the reminder status.
- `integration-security`: request signing, replay protection and secret handling for every machine-to-machine call.
- `automation-observability`: retries, the failure surface and the per-loan automation activity history.

### Modified Capabilities
- None. This is a new project.

## Impact

- **New codebase:** a Next.js (App Router) web app, a Convex backend (schema, functions, HTTP endpoints, scheduler and cron, live subscriptions for chat and dashboards), Clerk authentication, and n8n workflows in `n8n/workflows/`.
- **Scope beyond the brief:** multi-tenancy, two-level roles with a management UI, dashboards and chat all go beyond `PRD.md`. The brief's requirements still hold, applied within each neighbourhood.
- **External systems:**
  - a Clerk application (JWT template for Convex, webhook)
  - Convex deployments
  - self-hosted n8n, **pinned to `n8nio/n8n:2.49.9`** (Docker, with Postgres)
  - optional SMTP (Mailpit locally)
- **Secrets introduced:** two per-direction HMAC secrets, the n8n encryption key, the Clerk keys and webhook secret, and SMTP credentials. None is committed.
- **Docs:** `README.md`, `docs/SECURITY.md`, `docs/PRODUCTION.md`.
