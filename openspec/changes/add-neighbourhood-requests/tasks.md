# Tasks

## 1. Backend
- [ ] 1.1 Schema `tenantRequests` (indexes by status, by requester+status, by slug+status), limits, rate limit `tenantRequest`, audit target `tenantRequest`, views. Verify: typecheck.
- [ ] 1.2 `model/tenantCreation.ts` shared by `tenants.create` and approval. Verify: existing tenancy tests pass.
- [ ] 1.3 `convex/tenantRequests.ts`: submit, withdraw, listMine, listPending, pendingCount, approve, reject; matrix policy entries. Verify: matrix and new tests pass.
- [ ] 1.4 Account deletion withdraws and scrubs requests. Verify: test passes.

## 2. UI
- [ ] 2.1 `/join`: "Start a neighbourhood" form and the user's request status with withdraw. Verify: UI tests pass.
- [ ] 2.2 `/platform`: "Neighbourhood requests" panel with approve (optional public catalog) and reject (optional reason), and a pending count. Verify: UI tests pass.

## 3. Gate
- [x] 3.1 `openspec validate --strict`, the gate, Playwright, and a manual end-to-end check (request as a user, approve as a platform admin). Verify: all pass.
