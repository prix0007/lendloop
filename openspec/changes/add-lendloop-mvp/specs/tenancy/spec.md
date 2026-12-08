# Spec Delta

## Purpose

Organises LendLoop into neighbourhoods (tenants). Each neighbourhood is an isolated community with its own members, listings, loans, chat and administration. A person can belong to several neighbourhoods and move between them.

## ADDED Requirements

### Requirement: Neighbourhoods
The system SHALL support many neighbourhoods. Each has:
- a unique URL slug of 3–40 characters, lowercase letters, digits and hyphens
- a display name of 1–80 characters
- a "public catalog" setting, on by default

Only platform admins SHALL be able to create neighbourhoods or rename them.

#### Scenario: Platform admin creates a neighbourhood
- **WHEN** a platform admin creates a neighbourhood with an unused slug and a valid name
- **THEN** the neighbourhood exists and the admin is prompted to assign its first neighbourhood admin

#### Scenario: Duplicate slug
- **WHEN** a neighbourhood is created with a slug already in use
- **THEN** the operation fails with `CONFLICT`

#### Scenario: Non-platform-admin creates a neighbourhood
- **WHEN** a user who isn't a platform admin tries to create a neighbourhood
- **THEN** the operation fails with `FORBIDDEN`

### Requirement: Membership in multiple neighbourhoods
A user SHALL be able to be a member of any number of neighbourhoods, with one membership record per neighbourhood. Each membership has a role (`member` or `admin`), a Trusted Lender flag and a status (`active`, `pending`, `removed`).

#### Scenario: User in two neighbourhoods
- **GIVEN** a user who is an active member of neighbourhoods A and B
- **WHEN** they open the neighbourhood switcher
- **THEN** both A and B are listed

### Requirement: Active neighbourhood context
Every signed-in page except account-level pages SHALL operate within one active neighbourhood, chosen with a switcher and kept in the URL (`/n/<slug>/...`). A user with no active membership SHALL see a page explaining how to join with an invite.

#### Scenario: Switching neighbourhood
- **WHEN** a member of A and B switches from A to B
- **THEN** tools, loans, chat and admin views show only B's data

#### Scenario: No memberships
- **GIVEN** a signed-in user with no active membership
- **WHEN** they open the app
- **THEN** they see the "join with an invite" page and no tenant data

### Requirement: Invite links
A neighbourhood admin SHALL be able to create invite links. Each link:
- carries an unguessable token with at least 128 bits of randomness
- expires after a set time, at most 7 days
- can be limited to a maximum number of uses
- can be revoked
- can be set to require approval

Opening a valid link while signed in SHALL make the user an active member, or a pending one if approval is required.

#### Scenario: Join with a valid invite
- **GIVEN** a valid invite link that doesn't require approval
- **WHEN** a signed-in user opens it
- **THEN** they become an active `member` of that neighbourhood and it becomes their active neighbourhood

#### Scenario: Invite requiring approval
- **GIVEN** a valid invite link that requires approval
- **WHEN** a user opens it
- **THEN** their membership is `pending` and they can't see the neighbourhood's data until an admin approves it

#### Scenario: Expired, revoked or used-up invite
- **WHEN** a user opens an invite that is expired, revoked or out of uses
- **THEN** no membership is created, and they see a generic "invite not valid" message that doesn't say which neighbourhood it was for

#### Scenario: Already a member
- **WHEN** an active member opens an invite to the same neighbourhood
- **THEN** no second membership is created and the use count doesn't change

### Requirement: Approve, reject and remove members
A neighbourhood admin SHALL be able to approve or reject pending memberships and remove active members. Removing a member SHALL:
- deactivate the member's listings, following the listing-withdrawal rules
- cancel the member's pending borrow requests
- leave the member's approved loans, which must still be resolved
- revoke the member's access to the neighbourhood's data and chat

#### Scenario: Remove a member
- **GIVEN** a member with two listings and one pending request
- **WHEN** an admin removes them
- **THEN** their listings are deactivated, their pending request is cancelled, and they lose access to the neighbourhood

### Requirement: Leave a neighbourhood
A member SHALL be able to leave a neighbourhood, with the same effects as removal. Leaving SHALL be refused with `CONFLICT` if the member is the neighbourhood's last admin.

#### Scenario: Last admin tries to leave
- **GIVEN** a neighbourhood with exactly one admin
- **WHEN** that admin tries to leave
- **THEN** the operation fails with `CONFLICT`

### Requirement: Tenant isolation
Every listing, loan, chat conversation, message, invite, automation record and audit entry SHALL belong to exactly one neighbourhood. Every operation SHALL return or change data only for neighbourhoods where the caller has an active membership, unless the caller is a platform admin. Identifiers from another neighbourhood SHALL be treated as `NOT_FOUND`.

#### Scenario: Cross-tenant identifier
- **GIVEN** a user who is a member of A only
- **WHEN** they call any operation with a tool, loan, conversation or message identifier that belongs to B
- **THEN** the operation fails with `NOT_FOUND`

#### Scenario: Cross-tenant listing in a request
- **WHEN** a member of A tries to borrow a tool from B while A is active
- **THEN** the operation fails with `NOT_FOUND`

#### Scenario: Pending member sees nothing
- **GIVEN** a user whose membership in A is `pending`
- **WHEN** they call any data operation scoped to A
- **THEN** the operation fails with `NOT_FOUND`
