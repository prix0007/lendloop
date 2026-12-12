# Proposal

## Why

Only a platform admin can create a neighbourhood today. People who want to start one for their street have no way to ask, so growth depends on the owner noticing and creating each neighbourhood by hand.

## What Changes

- Any signed-in user can **request a new neighbourhood**: a name, an address (slug) and a short reason.
- A **platform admin reviews** each request on `/platform` and approves or rejects it, with an optional reason.
- **On approval:**
  - the neighbourhood is created through the same rules as `tenants.create`;
  - it starts with the public catalog off;
  - the requester becomes its first admin.
- The requester sees the request's status on `/join`: waiting, approved (with a link) or rejected (with the reason). They can withdraw a pending request.
- **Abuse limits:**
  - one pending request per user;
  - a per-user rate limit;
  - the slug is checked at submit time and again at approval, and is reserved only on approval.
- Every decision is audited. Deleting an account withdraws pending requests and clears the free-text reason.
- **Out of scope for this change:** email notifications. Status is shown in the app only.

## Capabilities

### New Capabilities
- `neighbourhood-requests`: users requesting new neighbourhoods and platform admins approving or rejecting them.

### Modified Capabilities
None. `tenants.create` and the existing assign-admin flow keep their behaviour.

## Impact

- **New Convex table:** `tenantRequests`.
- **New module:** `convex/tenantRequests.ts`, with `submit`, `withdraw`, `listMine`, `listPending`, `pendingCount`, `approve` and `reject`.
- **New shared helper:** `convex/model/tenantCreation.ts`.
- **New rate limit:** `tenantRequest`.
- **New audit target type:** `tenantRequest`.
- **UI:** a "Start a neighbourhood" card on `/join`; a "Neighbourhood requests" panel with a pending-count badge on `/platform`.
- **Account deletion** (`users.removeFromClerk`) now also withdraws and scrubs requests.
