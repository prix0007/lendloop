# LendLoop stress and load evidence (SOC 2 A1 / PI1 / CC6)

Two suites, both reproducible. Numbers below are from one run on a developer laptop (macOS, Node 22) and will vary.

## Method

| Suite | What | Run |
|---|---|---|
| A. In-process | convex-test (in-memory Convex with the real functions, components and aggregates), `vitest.stress.mts`, edge-runtime | `npx vitest run --config vitest.stress.mts` |
| B. Live HTTP | `scripts/stress/http-load.mjs` against the local anonymous Convex backend (`http://127.0.0.1:3211`) | `CONVEX_SITE_URL=... STRESS_SECRET=<CONVEX_INBOUND_SECRET> STRESS_LOAN_ID=<loan id> node scripts/stress/http-load.mjs [--concurrency 50] [--requests 2000]` |

Suite A measurements are attached to each test's meta and printed as `[STRESS] ...` lines by the reporter in `vitest.stress.mts` (edge-runtime swallows `console.log`). The volume, integrity and outbox tests build their instance with `makeLimitedT()` (`tests/stress/util.ts`), which is `makeT()` plus convex-test's `transactionLimits: true`, so Convex's real per-transaction limits apply (32,000 documents scanned, read bytes, index ranges). A query that scans too much fails here as it would in Convex.

The script refuses non-local targets unless `STRESS_ALLOW_REMOTE=1`, never prints the secret, and skips the write phases when `STRESS_LOAN_ID` is unset.

## Environment caveats (read before quoting any number)

- convex-test is in-process and single-threaded. Latencies are CPU cost of the function plus a mock database whose index reads are in-memory scans (slow on large tables). They are **not** production latencies; use them for relative cost, limit compliance and correctness only.
- convex-test serialises transactions. The "concurrent" tests therefore prove the logic is correct under any interleaving of whole transactions, not that Convex's OCC retries behave. Real Convex resolves the same races with optimistic concurrency control (design D5). Suite B exercises the real engine for the idempotency race.
- The local backend is a single dev process (`convex dev`, anonymous deployment) with one in-process isolate pool. It is not a production cluster; numbers show shape, not capacity. The HTTP client and server share one machine and CPU.
- The outbox test uses fake timers (`vi.runAllTimers`), which jump the clock coarsely. It proves the schedule's lower bounds and attempt counts, not wall-clock lateness.

## Suite A results (convex-test)

| # | Scenario | Result | Measured | Status |
|---|---|---|---|---|
| 1 | 200 concurrent signed POST `/n8n/automation-event`, SAME idempotency key | all 200; exactly 1 `created`, 199 `duplicate`; 1 row | total 106-206 ms; p50 87-172 / p95 97-194 / p99 98-198 ms per request | PASS |
| 2 | 200 concurrent, distinct keys | 200 x `created`, 200 rows | total 82-111 ms; p50 50-79 / p99 80-108 ms | PASS |
| 3 | 500 unsigned / tampered body / stale timestamp / signed-for-other-path | all 401 `{"error":"UNAUTHORIZED"}`; 0 automationEvents rows; audit log unchanged | total 58-62 ms; p99 51-57 ms | PASS |
| 3b | Valid signature replayed on the same path | `created` then `duplicate` (HMAC does not stop in-window replay; idempotency does) | n/a | PASS |
| 4a | `loans.request` x12 by one user | 10 OK, 11th and 12th RATE_LIMITED; second borrower still OK; 10 loans stored | 36-249 ms | PASS |
| 4b | `chat.send` x32 by one user | 30 OK, 31st and 32nd RATE_LIMITED; second user OK; 31 messages stored | 20-57 ms | PASS |
| 4c | `invites.redeem` x12 with a valid token | 10 OK, 11th RATE_LIMITED; second user OK | n/a | PASS |
| 4d | `invites.redeem` x12 with INVALID tokens | 10 x `invalid`, then RATE_LIMITED (D1 fixed) | n/a | PASS |
| 5 | Volume: 1 tenant, 3,000 tools, 10,000 loans (1,477 pending / 2,451 approved incl. 989 overdue / 3,051 returned / 1,482 declined / 1,539 cancelled), 300 members, 5,000 messages; limits enforced | every query completes, no "Scanned too many documents" | seed 15.0 s (tools 3.1 s, loans 11.4 s); see table below | PASS |
| 6 | 50 rounds of `Promise.all` of two approvals of overlapping loans | exactly 1 approved + 1 CONFLICT each round (50/50); non-overlapping pair both approve | 251-361 ms total | PASS |
| 7 | 2,000 random ops (create/remove tool, request/approve/decline/cancel/return, approve/remove member; 5 concurrent at a time; seed 20260101) | dashboard counts equal a full recount (5 loan statuses, active/pending members, active listings, onLoan, overdue); 0 overlapping approved loans; 0 duplicate pending (tool, borrower); no pending loan on a removed tool; 0 raw (non-app) errors | 2.5-2.7 s total, ~1.3 ms/op; ended with 310 loans / 238 tools; ~110 approvals, ~300 CONFLICTs | PASS |
| 8 | n8n outage: 20 loan.requested events, every POST fails (network error / HTTP 503) | each event: exactly 6 attempts, each retry no earlier than 1m, 5m, 30m, 2h, 6h; then `failed`; `lastError` has no `@`; mirror events `failed`; `outbox.failed` audit x20; dashboard `failedDeliveries` 0 -> 20; `listFailedAutomation` shows 20. n8n restored, `requeueOutbox` x20: counter 20 -> 0, all `delivered` with attempts 1; requeue of a delivered row rejected | 8.6 virtual hours; 140 fetch calls (120 failing + 20 recovery) | PASS |

### Scenario 5 query timings (ms; cold = first call, median of 5; convex-test, relative cost only)

| Query (caller) | cold | median | Notes |
|---|---|---|---|
| `dashboard.tenant` (tenant admin) | 118-150 | 99-101 | counts match seeded totals exactly, overdue 989 |
| `tools.list` (member) | 5,200-5,600 | 5,200-5,600 | returns 500 of 3,000 (hard cap); N+1 query per card |
| `tools.list` category filter | 4,000-4,100 | 3,900-4,200 | |
| `loans.listIncoming` (owner of 600 loans) | 70 | 47-49 | capped at 200 |
| `loans.listMyRequests` | 32 | 30 | capped at 100 |
| `admin.listLoans` first 50 | 109-126 | 96-111 | |
| `admin.listLoans` status=approved / overdueOnly, first 50 | 15-21 | 17-21 | full walk of overdue filter: 10 pages, 989 rows, ~210 ms |
| `chat.messages` first page (50) | 11-12 | 6 | |
| `chat.listConversations` (user in 150 loan threads + channel) | 490-580 | 500-570 | 101 rows: the 100 newest conversations (cap `MAX_CONVERSATIONS`) + channel |
| `chat.listConversations` (light user) | 7-10 | 7-10 | |
| `chat.unreadTotal` (heavy user) | 485-520 | 485-520 | |
| `chat.unreadTotal` worst case (200 convs x 170 unread) | 5,000 | n/a | PASS within limits (D2 fixed: O(1) unread via `messageSeq`/`readSeq`) |

The `tools.list` time is dominated by convex-test scanning the 10,000-row loans table once per card (an in-memory artifact). In real Convex each is an indexed range read. The N+1 shape (about 500 index ranges and ~1,500 document reads per call) stays inside limits.

## Suite B results (live local backend, real HTTP, Convex engine)

Target `http://127.0.0.1:3211` (`convex dev`, anonymous deployment, seeded with `seed:run`), signed with the deployment's `CONVEX_INBOUND_SECRET` (not recorded here). Latency is wall clock from the Node client, includes localhost TCP, 50 concurrent connections.

Run 1: `--concurrency 50 --requests 2000` (400 per phase)

| Phase | Requests | Status histogram | p50 | p95 | p99 | max | req/s | Result |
|---|---|---|---|---|---|---|---|---|
| signed GET `/n8n/overdue-loans` | 400 | 400 x 200 | 43 ms | 56 ms | 69 ms | 73 ms | 989 | PASS |
| bad-signature flood (unsigned, tampered, stale, wrong path; GET + POST) | 400 | 400 x 401 | 49 ms | 81 ms | 85 ms | 88 ms | 931 | PASS |
| signed POST automation-event, 400 unique keys | 400 | 400 x 200, 400 `created` | 120 ms | 133 ms | 137 ms | 144 ms | 404 | PASS |
| signed POST automation-event, ONE duplicate key | 400 | 400 x 200, exactly 1 `created` | 74 ms | 81 ms | 83 ms | 87 ms | 655 | PASS |
| mixed soak (25% each: overdue GET, bad signature, duplicate key, unique key) | 400 | 300 x 200, 100 x 401 | 69 ms | 104 ms | 110 ms | 112 ms | 665 | PASS |

Database check after run 1: 502 `automationEvents` rows for the test loan = 400 unique + 1 duplicate-key row + 100 unique + 1 duplicate-key row from the mixed phase. Exactly-once held against the real engine (no 5xx under OCC contention on one key). Network errors: 0.

Run 2: `--concurrency 100 --requests 5000` (1,000 per phase): all phases PASS, 0 network errors, 0 unexpected statuses. GET p99 115 ms; bad-signature p99 103 ms; unique-key POST p99 246 ms (424 req/s); duplicate-key POST p99 191 ms (exactly 1 `created`); mixed p99 151 ms (750 x 200, 250 x 401).

Observation: the write path (about 400-420 req/s on this machine) is roughly 2.5x slower than authentication-only rejection (about 930-1,170 req/s): a 401 costs only the HMAC check and no database transaction, so unauthenticated floods are cheap to absorb relative to accepted writes.

## Defects found (all fixed in Wave 3; re-run on merged main: 19/19 stress tests pass)

| ID | Severity | Where | Summary | Test |
|---|---|---|---|---|
| D1 | medium | `convex/invites.ts` `redeem` | Invalid-token attempts are never rate limited. `rateLimiter.limit` runs before the token lookup, but the mutation then throws NOT_FOUND "Invite not valid", and a thrown Convex mutation rolls back all writes including the rate limiter's counter. 25 consecutive bad guesses by one user all return NOT_FOUND, none RATE_LIMITED. The 10/hour limit (D10) only throttles successful or already-member redemptions, so it does not slow token guessing. 256-bit tokens make brute force infeasible, but the control as specified does not work for its main threat. | **Fixed (Wave 3):** invalid tokens return `{status: "invalid"}` without throwing, so the limiter write commits. Regression: `tests/stress/rate-limits.test.ts` 4d (passing). |
| D2 | medium | `convex/chat.ts` `buildRows` / `countUnread` (`unreadTotal`, `listConversations`) | Unread counting scans up to `UNREAD_SCAN` (300) messages per conversation for up to `MAX_CONVERSATIONS` (200) conversations. A member in 200 conversations with 170 unread messages each reads about 34,000 messages and fails with "Scanned too many documents in a single function execution (limit: 32000)". Both queries, including the always-subscribed nav-badge `unreadTotal`, would error for that user, and a 485 ms / 150-conversation case shows the cost is large even below the limit. Fix: bound the total scan budget across conversations, or `take(LIMITS.unreadCap + 1)` per conversation (the displayed cap is 99), or keep a per-participant unread counter. | **Fixed (Wave 3):** per-conversation `messageSeq` and per-participant `readSeq` make unread counts O(1); conversations read capped at 100, newest first. Regression: `tests/stress/volume.test.ts` 5b (passing), `tests/convex/chat/conversation-cap.test.ts`. |
| D3 | low | `convex/tools.ts` `list` | Listing is a hard `take(500)` with no cursor. A neighbourhood with more than 500 active tools (3,000 in the stress seed) silently shows only the newest 500; older listings are reachable only through the category filter, and categories can also exceed 500. Also an N+1 read pattern (one `loans` index range per card). Not a limit violation; a functional ceiling. | `tests/stress/volume.test.ts` scenario 5 asserts the cap of 500 |
| I1 | info | `convex/n8nHttp.ts` | A validly signed request can be replayed within the +-300 s window (no nonce). Impact is nil for `automation-event` and `workflow-error` because idempotency keys make them no-ops (verified, 3b); `overdue-loans` is a read of borrower emails, so a captured signed GET is replayable for 5 minutes. Accepted risk per D7/D8; documented here for completeness. | 3b |

## Controls evidenced

- Idempotent, authenticated writes at 200-concurrent and 1,000-concurrent scale (PI1.2, CC6.6/CC6.7).
- Unauthenticated, forged, tampered, stale and cross-path requests are rejected with an identical 401 and cause zero writes (CC6.1, CC6.6).
- Overlap invariant and aggregate counters hold under contention and 2,000 random operations (PI1.2, PI1.3).
- Dashboard and list reads stay within Convex limits at 10x the expected tenant size, except D2 (A1.1, A1.2).
- Outbox backoff, `failed` state, failed counter, requeue recovery (A1.2, CC7.2, CC7.4).
- Per-user rate limits saturate exactly and are isolated per user, except the invalid-token gap D1 (CC6.1).

## Failure drills (task 16.4), run 2026-12-09 on the local stack

| Drill | What was done | Observed |
|---|---|---|
| n8n outage | `docker stop` n8n, then a borrower request (enqueues a `loan.requested` outbox row) | Attempt 1 and attempt 2 recorded `network error`; the row stayed `pending` with the 1 min, then 5 min backoff. After n8n was restarted, attempt 3 delivered automatically and the email ("New request for your Stand mixer") arrived in Mailpit. |
| Retries exhausted, then requeue | Not waited out live (the full backoff is about 9.5 h, and `deliver` refuses early runs by design) | Covered by `tests/stress/outbox-outage.test.ts` (full schedule → `failed`, nothing lost), `tests/convex/integration/admin.test.ts` (requeue resets, delivers and audits) and `tests/ui/admin/admin-pages.test.tsx` (the failure appears in the admin view and can be re-queued). |
| Broken node | A notification for an unknown loan forced the write-back node to fail | The error workflow recorded exactly one `n8n-error` row, which shows on the admin failures panel. |
| Demoted admin | `e2e/roles-live.spec.ts`: promote, then demote, while the member's page stays open | Admin data appears and then disappears without a reload. |
