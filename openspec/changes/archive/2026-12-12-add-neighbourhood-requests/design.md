# Design

## Context

- **Creating neighbourhoods today:** `tenants.create` (platform admin only) validates the name and slug, enforces a unique slug, creates the neighbourhood channel and audits the creation.
- **Assigning admins today:** `platform.assignTenantAdmin` creates an admin membership and audits it.
- **Roles live in Convex**, and privilege changes always come from an authorised actor's decision.

## Decisions

### R1: Separate request table; a neighbourhood exists only after approval
- Requests live in `tenantRequests`, not as "pending" neighbourhoods.
- So no other code path (catalog, membership, isolation matrix) ever sees an unapproved neighbourhood.
- On approval, the neighbourhood is created through one shared helper (`model/tenantCreation.ts`), which `tenants.create` also uses, so the validation and audit rules can't drift apart.

### R2: Slug reserved on approval, checked twice
- `submit` rejects a slug already used by a neighbourhood or by another pending request.
- `approve` checks again, because an admin may have created a neighbourhood with that slug in the meantime.
- Rejected and withdrawn requests free the slug. Holding a pending request is the only "reservation", and each user can have one.

### R3: Abuse controls
- **Limits:** one pending request per user; a fixed-window rate limit of 3 submissions per user per 24 hours; length limits on name, slug and reason.
- **Errors:** non-requesters get `NOT_FOUND` for someone else's request, so its existence isn't disclosed. Deciding an already-decided request returns `CONFLICT`.

### R4: Requester becomes first admin
- Approval inserts an active admin membership for the requester, audited as `member.role_changed` with `source: "tenantRequests.approve"`.
- The privilege is granted by the approving platform admin's decision, never by the requester.
- If the requester's account has since been deleted, approval fails with `CONFLICT`.

### R5: New neighbourhoods start private
- `publicCatalog` is false on approval.
- The new admin can't yet change it, because that's a platform action today. The approving admin can turn it on when approving.

### R6: Data minimisation
- **Platform admins see:** the requester's first name and email, and the request fields.
- **Requesters see only their own requests:** status, the decision reason and, once approved, the neighbourhood's slug.
- **Account deletion:**
  - pending requests are withdrawn;
  - the reason text is cleared on all of the user's requests;
  - approved requests keep their link to the neighbourhood.

### R7: No email in this change
- Status is visible on `/join`, which requesters already land on.
- An `email` channel would need a new signed event type on the Convex to n8n link. That's deferred.

## Risks

- **Spam requests:** handled by the rate limit, one pending request per user, and admin review.
- **Slug squatting:** bounded to one slug per user at a time. Abandoned pending requests can be rejected by an admin.
