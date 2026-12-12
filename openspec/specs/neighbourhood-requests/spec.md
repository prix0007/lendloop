# neighbourhood-requests Specification

## Purpose

Lets signed-in users ask for a new neighbourhood and lets platform admins approve or reject those requests.

## Requirements

### Requirement: Submit a neighbourhood request
Any signed-in user SHALL be able to request a new neighbourhood.
- **Fields:** a name (1–80 characters), a slug (3–40 characters: lowercase letters, digits and hyphens) and an optional reason (up to 300 characters).
- **Limits:** a user SHALL have at most one pending request, and SHALL be rate-limited to 3 submissions per 24 hours.
- **Slug check:** the system SHALL reject a slug already used by a neighbourhood or by another pending request.

#### Scenario: Valid request
- **WHEN** a signed-in user submits a valid name, a free slug and a reason
- **THEN** a pending request is stored, audited, and shown to them on `/join` as waiting for review

#### Scenario: Second pending request
- **WHEN** a user with a pending request submits another
- **THEN** the system rejects it with `CONFLICT`

#### Scenario: Slug already taken
- **WHEN** the slug matches an existing neighbourhood or another pending request
- **THEN** the system rejects it with `CONFLICT`

#### Scenario: Anonymous caller
- **WHEN** an unauthenticated caller submits a request
- **THEN** the system rejects it with `UNAUTHENTICATED`

### Requirement: Platform admin review
Only platform admins SHALL list pending requests (oldest first) and see the pending count. The requester's first name and email SHALL be shown alongside each request. Everyone else SHALL get `FORBIDDEN`.

#### Scenario: Non-admin lists requests
- **WHEN** a user who is not a platform admin lists pending requests
- **THEN** the system rejects it with `FORBIDDEN`

### Requirement: Approve a request
A platform admin SHALL be able to approve a pending request. Approval SHALL, in one transaction:
- check the slug is still free;
- create the neighbourhood with its channel, public catalog off unless the admin turns it on;
- make the requester an active admin of it;
- mark the request approved;
- audit each step.

#### Scenario: Approval creates the neighbourhood
- **WHEN** a platform admin approves a pending request
- **THEN** the neighbourhood exists, the requester is its admin, and the requester sees it among their neighbourhoods

#### Scenario: Slug taken since submission
- **WHEN** the slug was taken after the request was submitted
- **THEN** approval fails with `CONFLICT`, and the request stays pending

#### Scenario: Already decided
- **WHEN** the request is no longer pending
- **THEN** approve and reject fail with `CONFLICT`

### Requirement: Reject or withdraw a request
- A platform admin SHALL be able to reject a pending request, with an optional reason of up to 200 characters. The reason is shown to the requester.
- The requester SHALL be able to withdraw their own pending request.
- Other users SHALL get `NOT_FOUND` for requests that aren't theirs.

#### Scenario: Rejection with reason
- **WHEN** a platform admin rejects a request with a reason
- **THEN** the requester sees "Rejected" and the reason, and can submit a new request

#### Scenario: Withdrawing someone else's request
- **WHEN** a user tries to withdraw another user's request
- **THEN** the system rejects it with `NOT_FOUND`

### Requirement: Account deletion
When a user's account is deleted, the system SHALL withdraw their pending requests and clear the reason text on all their requests.

#### Scenario: Requester deletes their account
- **WHEN** a user with a pending request deletes their account
- **THEN** the request becomes withdrawn, and its reason is removed
