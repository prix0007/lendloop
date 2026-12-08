# LendLoop end-to-end suites

Playwright suites for the lending flow, join-by-invite, live role changes and two-browser live chat.
They have **not** been executed in the build environment (no Clerk dev instance, no running stack);
the integrator runs them in Group 16. Selectors are role/label based and may need small adjustments to
match the final UI.

## Prerequisites

1. Stack running: `npm run dev` (Next.js), `npx convex dev` (dev deployment), optional n8n.
2. Seed data on the **dev** deployment only:
   ```bash
   npx convex env set SEED_ALLOWED true
   npx convex env set SEED_CLERK_MAP '{"maya":{"clerkId":"user_...","email":"..."},"lee":{...},"sam":{...},"pat":...}'
   npx convex run seed:run        # idempotent: running it twice changes nothing
   ```
   `SEED_CLERK_MAP` binds seed personas (`platform`, `maya`, `sam`, `lee`, `noor`, `olga`, `omar`) to real
   Clerk test users so you can sign in as them. Without it the seed uses placeholder ids (fine for
   backend work, not for e2e).
3. Clerk dev-instance test users (email + password sign-in enabled), one per role below.
4. Optional Clerk testing token (avoids bot protection). `@clerk/testing` is not installed here; the
   helper in `e2e/support/auth.ts` adds `__clerk_testing_token` to Frontend API calls itself:
   ```bash
   curl -s -X POST https://api.clerk.com/v1/testing_tokens \
     -H "Authorization: Bearer $CLERK_SECRET_KEY" | jq -r .token
   ```
   Tokens are short lived; export the result as `E2E_CLERK_TESTING_TOKEN` right before the run.

## Environment

| Variable | Meaning |
|---|---|
| `E2E_BASE_URL` | App origin; default `http://localhost:3000` (a dev server is started when unset) |
| `E2E_TENANT_SLUG` | Neighbourhood to test in; default `maple-court` (seeded) |
| `E2E_ADMIN_EMAIL/_PASSWORD` | Admin of that neighbourhood (seed persona `maya`) |
| `E2E_LENDER_EMAIL/_PASSWORD` | Plain member who lists tools (seed `lee`); `E2E_LENDER_FIRST_NAME` default `Lee` |
| `E2E_BORROWER_EMAIL/_PASSWORD` | Plain member who borrows (seed `sam`) |
| `E2E_JOINER_EMAIL/_PASSWORD` | Clerk user with **no** memberships |
| `E2E_INVITE_TOKEN` | A fresh, valid invite for the slug, created by the admin (single use is fine) |
| `E2E_PLATFORM_EMAIL/_PASSWORD` | Platform admin (seed `platform`); reserved for platform suites |
| `E2E_CLERK_TESTING_TOKEN` | Optional, see above |

A spec whose variables are missing is **skipped with the missing names in the reason**; it never fails
for lack of credentials. Credentials are only ever read from the environment; never commit them.

## Run

```bash
npm run test:e2e                       # all suites
npx playwright test e2e/chat-live.spec.ts --headed
```

Chromium must be installed once: `npx playwright install chromium`.

## Suites

| File | Covers |
|---|---|
| `lending.spec.ts` | list a tool, request, approve, return, with live updates for the other party |
| `join.spec.ts` | anonymous redirects (no creds needed), invalid invite message, valid invite join |
| `roles-live.spec.ts` | promote/demote while the member's session is open; plain member sees no admin data |
| `chat-live.spec.ts` | message within 2 s, unread badge appears and clears, bodies render as text |
