# LendLoop production guide

LendLoop is **designed to** SOC 2 but is **not certified**. This document lists what must be decided and done outside the code before real users, and what a SOC 2 audit would additionally require. Items are recommendations for the owner to review; none is enforced by the repository.

Related: [SECURITY.md](SECURITY.md) (controls in code), `openspec/changes/add-lendloop-mvp/design.md` (D6-D9, D19-D22).

## 1. Secrets and rotation

Secrets: `N8N_INBOUND_SECRET`, `CONVEX_INBOUND_SECRET` (separate per direction), `CLERK_WEBHOOK_SECRET`, `CLERK_SECRET_KEY`, n8n encryption key, Postgres and SMTP credentials.

- Store them in a managed secret store (cloud secret manager or equivalent) and inject at deploy time. Convex secrets live in Convex environment variables (production deployment, set separately from dev); n8n secrets in the container environment or n8n credentials. Never commit them; CI secret scanning is a backstop only.
- Use different values for dev, staging and production. Generate each HMAC secret with at least 32 random bytes.
- Rotate HMAC secrets at least every 90 days and on any suspected exposure or staff departure. The verifier accepts one secret per direction, so rotation is a brief coordinated change: set the new value in both Convex and n8n, then confirm with the integration check (`scripts/verify-integration.sh`). Outbox retries cover the short gap. Consider adding dual-secret acceptance if zero-gap rotation is required.
- Rotate the Clerk keys and webhook secret on the same schedule; rotating the n8n encryption key requires re-entering stored credentials.
- Record each rotation (date, who, reason) in the change log.

## 2. n8n operations

- Pinned image: `n8nio/n8n:2.49.9`. Keep Postgres and Mailpit/SMTP images pinned to exact tags.
- **Queue mode** for production: run a main process, one or more workers and Redis, with Postgres as the database, so that a slow email send cannot block webhook acknowledgement. Keep `EXECUTIONS_DATA_MAX_AGE` at 7 days (168 h) and prune on.
- **Upgrade policy:** upgrade n8n deliberately, never by floating tag. Read the release notes (task-runner and `$env` changes matter, D19), bump the pin in a PR, run the full suite plus `scripts/verify-integration.sh` against a staging stack, then roll forward. Review the pin at least monthly and immediately for security advisories. Re-export the workflows after an upgrade and check the diff for secrets.
- Task runners: keep `NODE_FUNCTION_ALLOW_BUILTIN=crypto` and `N8N_BLOCK_ENV_ACCESS_IN_NODE` as configured; the fallback to the built-in Crypto node (D19) is documented in the design.
- Put n8n behind TLS and restrict the editor UI to admins (VPN, IP allow-list or SSO). Only the signed webhook path needs to be reachable from Convex.
- Email: switch from the mock channel to real SMTP with SPF, DKIM and DMARC configured for the sending domain.

## 3. Deduplication

Outbound delivery is at-least-once. The idempotency keys (`notify:<eventId>`, `reminder:<loanId>:<date>`) make write-backs safe, but a retry after a lost acknowledgement can send a second email. To remove this in production, use a transactional email provider that supports an idempotency key and pass `X-Idempotency-Key`, or have n8n check `automationEvents` for a `sent` row before sending. Alert if duplicates are reported.

## 4. Monitoring and alerting

- Alert on: outbox `failed` count above zero (visible on the admin dashboard), any n8n error-workflow event, HTTP 401 spikes on `/n8n/*` (clock skew or probing), Clerk webhook failures, Convex function error rate.
- Ship Convex logs and n8n logs to a central store; logs must remain free of emails, tokens and message bodies.
- Keep NTP synced on the n8n host (the signature window is +/-300 s).
- Define an on-call owner, severities and response times.
- Run a synthetic check that enqueues a test event and verifies a delivery record.

## 5. Backups, retention and deletion

- **Convex:** enable scheduled backups on the production deployment and test a restore into a throwaway deployment at least quarterly. Set RPO and RTO targets and record them.
- **Postgres (n8n):** daily encrypted backups; n8n holds workflows, credentials (encrypted) and short-lived executions.
- **Retention (proposed, owner to confirm):** audit log 13 months; loan history 24 months after return; **chat messages 12 months**, or 90 days after a loan thread closes, then purged by a scheduled job (not yet implemented, to be added before launch); n8n executions 7 days; backups 35 days.
- **Deletion requests:** a user leaving a neighbourhood loses access immediately (their listings and pending requests are withdrawn in bounded batches by a scheduled continuation). Clerk account deletion (`user.deleted`, Svix-verified) propagates as follows: the Clerk id is tombstoned (`deletedClerkIds`), so a late `user.created`/`user.updated` or `users.ensure` cannot recreate the user; the `users` row is anonymised first (email, name, clerk id, `platformAdmin` cleared); every membership is withdrawn; outbox rows addressed to the user lose the recipient email and name (pending ones become `failed`/`recipient_deleted` and can no longer be re-queued) and rows they acted on lose the actor name; if the user was the sole admin of a neighbourhood or the sole platform admin the deletion still proceeds and `governance.admin_orphaned` / `governance.platform_admin_orphaned` is written to the audit log for an operator to act on. Not yet erased: chat message bodies and audit-log references (they hold the anonymised user id only).
- **Outbox payload retention:** once delivered, an outbox row's payload is scrubbed (recipient email/name and actor name blanked) and the row is deleted after 30 days by the daily `outbox purge` cron. Failed rows are kept for operators until requeued or the recipient is deleted.
- `N8N_WEBHOOK_URL` must be `https://`; the webhook is called with `redirect: "error"`. Plain `http://localhost` is only accepted in development with `ALLOW_INSECURE_AUTOMATION_URL=1`.

## 6. Per-user timezones

Dates are UTC calendar strings (`convex/lib/dates.ts`). "Overdue" flips at 00:00 UTC, which is the wrong local day for many users, and the daily reminder runs on one schedule. Before launching outside one timezone: store a timezone per user or neighbourhood, evaluate overdue per tenant, and schedule reminders in local morning hours.

## 7. Admin SSO and MFA

- Enforce MFA in Clerk for every platform admin and neighbourhood admin (Clerk dashboard policy); prefer SSO or passkeys.
- Admin roles are Convex data (D1), so MFA cannot be inferred from them; verify the Clerk policy covers all admins and review the admin list quarterly.
- Protect the Convex, Clerk, n8n, hosting and DNS consoles with MFA and named accounts; no shared logins.
- Keep the platform-admin allow-list (`PLATFORM_ADMIN_EMAILS`) to the minimum and review it with the rest.

## 8. SOC 2 organisational controls (not provided by code)

An audit examines people and process as well as software. Still required:

- Written policies: information security, access control, change management, incident response, business continuity and DR, data retention and disposal, vendor management, acceptable use, risk assessment.
- Risk register and annual risk assessment; named security owner.
- Change management: branch protection, required PR review and passing CI, release approvals, evidence retained (CC8.1).
- Access reviews (quarterly), onboarding and offboarding checklists, least-privilege on cloud consoles.
- Security awareness training and background checks as applicable.
- Vendor due diligence and collected SOC 2 reports for Clerk, Convex, the hosting provider and the email provider.
- Incident response plan with a tabletop exercise; breach-notification procedure.
- Endpoint security and encryption for staff devices.
- Vulnerability management: dependency scanning (`npm run audit`, Dependabot or equivalent), patch SLAs, image scanning for the n8n container.
- Evidence collection and a Type I then Type II observation period with an auditor.
- Privacy notice and terms; confirm data residency for Convex, Clerk and n8n hosting.

## 9. Penetration testing

Before launch and annually after: commission an independent test covering tenant isolation (IDOR across `tenantId`), invite redemption, role escalation, HMAC and replay handling on `/n8n/*` and `/clerk-webhook`, chat XSS and abuse, rate limiting, CSP and header review, and the n8n deployment (editor exposure, credentials, task-runner sandbox). Track findings to closure and retest. Run the repository's isolation and RBAC matrices (`tests/convex/matrix/`) before every release as a regression gate.

## 10. Known limitations (accepted for MVP)

- Overdue status in queries is computed from the server clock at query time, so it refreshes only on the next data change. Production: a daily cron touches state, or the client passes today's date.
- `listIncoming` and `listMyRequests` cap results at 200 and 100 rows respectively; there is no pagination yet.
- `dashboard.rebuildCounters` runs as a single transaction. It is an operator tool: run it per table at low traffic.
- `chat.send` is not audited: messages are themselves the record. Moderation actions are audited.
- `platform.searchUsers` matches on email prefix only.

## 11. Pre-launch checklist

- [ ] DNS for `lendloop.prix0007.dev` and Clerk subdomains verified (section 12)
- [ ] Production Convex deployment with its own env vars and secrets
- [ ] Clerk production instance, JWT template `convex`, MFA policy, webhook secret
- [ ] n8n on Fly (section 13): owner account created, MFA on, workflows imported and activated, error workflow assigned
- [ ] Real SMTP with SPF, DKIM, DMARC
- [ ] Alerts and on-call defined
- [ ] Backup and restore drill completed
- [ ] Retention and deletion procedures approved
- [ ] Branch protection and required reviews enabled
- [ ] Pen test completed and findings resolved
- [ ] `npm run ci`, `npm run check:final` and the Playwright suite green on the release commit

## 12. Custom subdomain (lendloop.prix0007.dev)

No code changes are needed. The CSP reads the Clerk host from the publishable key, and the Convex origin from `NEXT_PUBLIC_CONVEX_URL`. All app links are relative. Add the records below at the DNS provider for `prix0007.dev`. Copy the exact target values from each dashboard, because Clerk's targets are specific to your instance.

| Host | Type | Target | Purpose |
|------|------|--------|---------|
| `lendloop` | CNAME | value shown by Vercel (Project → Domains), usually `cname.vercel-dns.com` | The web app |
| `clerk.lendloop` | CNAME | `frontend-api.clerk.services` | Clerk Frontend API (the `pk_live_` key resolves to this host) |
| `accounts.lendloop` | CNAME | `accounts.clerk.services` | Clerk hosted account pages |
| `clkmail.lendloop` | CNAME | from the Clerk dashboard | Clerk email sending |
| `clk._domainkey.lendloop`, `clk2._domainkey.lendloop` | CNAME | from the Clerk dashboard | DKIM for Clerk email |

Steps:
1. In Vercel, add `lendloop.prix0007.dev` to the project, then create the CNAME. If Cloudflare manages DNS, use "DNS only" (grey cloud) for every record above, because Clerk and Vercel each issue their own certificates.
2. Create the Clerk **production** instance with the application domain `lendloop.prix0007.dev`. Add the Clerk records, wait for Clerk to verify them and issue certificates, then copy `pk_live_…` and `sk_live_…` into Vercel's environment variables.
3. In Clerk production: create the `convex` JWT template, require email verification (the platform-admin bootstrap matches on email), and point the webhook at `https://<prod-deployment>.convex.site/clerk-webhook`. Then set `CLERK_WEBHOOK_SECRET` and `CLERK_JWT_ISSUER_DOMAIN=https://clerk.lendloop.prix0007.dev` in the Convex production env.
4. n8n: deploy it to Fly with section 13. You can give it `n8n.prix0007.dev` (CNAME to the Fly app) or keep `*.fly.dev`. Either way, `scripts/fly-n8n.sh convex-env` sets Convex `N8N_WEBHOOK_URL`.
5. Check: `curl -sI https://lendloop.prix0007.dev | grep -i content-security-policy` should show `https://clerk.lendloop.prix0007.dev`. Then sign in once and run `platform:bootstrap`.

## 13. n8n on Fly.io

Files: `deploy/fly/n8n/` (`fly.toml`, `Dockerfile`, `.dockerignore`) and `scripts/fly-n8n.sh`.

The setup is one always-on `shared-cpu-1x` machine with 1 GB of RAM. It uses SQLite on a 1 GB volume and the same pinned image as `docker-compose.yml` (`n8nio/n8n:2.49.9`). Costs:
- the machine: about US$6 a month
- the volume: a few cents a month

The machine stays on because the overdue-reminder Schedule trigger has to fire, and the loan-event webhook shouldn't wait for a cold start. Mailpit and Postgres aren't used here. Notifications go to the mock channel until you set up SMTP.

Order of operations (Convex prod must exist first, since n8n needs its `.convex.site` URL):

```bash
fly auth login                                   # once
FLY_APP=lendloop-n8n scripts/fly-n8n.sh setup     # app + 1 GB volume (billing starts)
scripts/fly-n8n.sh secrets                        # generates HMAC + encryption keys into deploy/fly/n8n/.env.fly, stages them
scripts/fly-n8n.sh deploy                         # build on Fly's builder, deploy https://<app>.fly.dev
#  -> immediately open https://<app>.fly.dev and create the n8n owner account (see "Editor lock-down")
scripts/fly-n8n.sh import                         # import the 4 committed workflows (inactive)
#  -> in the n8n UI: activate request notification, overdue reminders, error handler
scripts/fly-n8n.sh convex-env                     # set N8N_INBOUND_SECRET, CONVEX_INBOUND_SECRET, N8N_WEBHOOK_URL on Convex prod
CONVEX_SITE_URL=https://<prod>.convex.site scripts/verify-integration.sh   # signed end-to-end check
scripts/fly-n8n.sh status
```

App names on Fly are global. If `lendloop-n8n` is taken, set `FLY_APP` to another name for every command; the hostname and webhook URL follow it. `FLY_REGION` defaults to `iad`, near Convex Cloud.

**Secrets.**
- `deploy/fly/n8n/.env.fly` holds the only copy of `N8N_ENCRYPTION_KEY`, so store it in your password manager. Losing it loses the n8n credential store.
- The file is git-ignored, and the build only uploads `n8n/workflows` to Fly's builder (`.dockerignore`).
- The script never prints secret values.
- To rotate: edit the file, re-run `secrets` and `deploy`, then `convex-env`.

**Editor lock-down.**
- The n8n editor is public until an owner exists. Create the owner account straight after the first deploy, then turn on MFA in n8n (Settings → Personal).
- Telemetry, templates, the public API and community packages are switched off in `fly.toml`.
- To hide the editor completely after setup: add `N8N_DISABLE_UI = "true"` to `[env]` and redeploy. Webhooks keep working. Remove it again when you need to edit.

**SMTP.**
1. Create an n8n credential named `LendLoop SMTP` in the UI.
2. Set `SMTP_ENABLED=true` and `SMTP_FROM` in `.env.fly`.
3. Run `secrets` and `deploy`.

**Custom hostname (optional).**
1. `fly certs add n8n.prix0007.dev --app <app>`.
2. Add the CNAME `n8n` → `<app>.fly.dev`.
3. Change `HOST` in `scripts/fly-n8n.sh` (or the `-e` values on deploy) and re-run `deploy` and `convex-env`.

**Backups.** Snapshots of the volume are daily, kept for 5 days by default (`fly volumes snapshots list`). The workflows themselves are in git.
