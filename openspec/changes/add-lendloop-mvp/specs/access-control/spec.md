# Spec Delta

## Purpose

Defines who may do what in LendLoop: authentication, the two-level role model (platform and neighbourhood), membership checks and ownership rules, all enforced on the server so the UI is never the only safeguard.

## ADDED Requirements

### Requirement: Authenticated app routes
Every app route except the landing page and the sign-in and sign-up pages SHALL require a valid session. Visitors without one SHALL be redirected to sign-in.

#### Scenario: Anonymous visitor opens an app route
- **WHEN** a visitor without a session opens any `/n/<slug>/...` app page other than the public catalog, or `/platform`
- **THEN** they are redirected to the sign-in page

### Requirement: Server-side authentication on every operation
Every backend read and write operation, except the public catalog, SHALL reject a caller who has no valid identity token with error code `UNAUTHENTICATED`. Nothing is read or changed when this happens.

#### Scenario: Backend call without identity
- **WHEN** any non-public backend operation is invoked without an identity token
- **THEN** it fails with `UNAUTHENTICATED`
- **AND** no data is returned or modified

### Requirement: User record provisioning
The system SHALL keep exactly one user record per identity-provider account. The record stores only the email address, the first name and the platform-admin flag. New users aren't platform admins and have no neighbourhood memberships. Neighbourhood roles and Trusted Lender belong to memberships, as defined in `tenancy`.

#### Scenario: First sign-in creates a user record
- **GIVEN** an account that has no user record
- **WHEN** the user signs in for the first time
- **THEN** a user record is created without platform admin and with no memberships

#### Scenario: Repeat provisioning is idempotent
- **WHEN** the same account is provisioned again, from a sign-in or the identity-provider webhook
- **THEN** no second record is created
- **AND** the platform-admin flag and memberships are unchanged

#### Scenario: Identity-provider webhook is verified
- **WHEN** a user-sync webhook arrives with a missing or invalid provider signature
- **THEN** it is rejected with HTTP 401 and no user record changes

### Requirement: Roles are server-controlled
Roles, the platform-admin flag and Trusted Lender SHALL be changeable only through the role-management operations, and only by callers holding the required admin role (see `role-management`). Profile and provisioning operations SHALL ignore any role field.

#### Scenario: User attempts to self-promote through the profile
- **WHEN** a user calls a profile or provisioning operation with a role, platform-admin or Trusted Lender value
- **THEN** the value is ignored and nothing changes

#### Scenario: Platform admin bootstrap respects the allow-list
- **WHEN** an operator runs the platform admin bootstrap for an email not on the allow-list
- **THEN** the command fails and no role changes

#### Scenario: Platform admin bootstrap promotes an allow-listed user
- **GIVEN** an existing user whose email is on the allow-list
- **WHEN** an operator runs the bootstrap for that email
- **THEN** the user becomes a platform admin and an audit entry is recorded

### Requirement: Membership enforcement
Every operation on data scoped to a neighbourhood SHALL first check that the caller has an `active` membership in that neighbourhood, or is a platform admin acting in oversight. If not, it fails with `NOT_FOUND`.

#### Scenario: Non-member access
- **WHEN** a user calls any operation scoped to a neighbourhood they don't belong to
- **THEN** it fails with `NOT_FOUND`

### Requirement: Ownership enforcement
Operations on a listing or loan SHALL be allowed only to the party the lending rules name: the tool owner, the borrower, or a neighbourhood admin or platform admin for admin operations. Admins do not get owner or borrower actions on loans that aren't theirs.

#### Scenario: Non-owner edits a listing
- **WHEN** a user tries to edit or delete a listing they don't own
- **THEN** the operation fails with `NOT_FOUND` and the listing is unchanged

#### Scenario: Non-owner decides a request
- **WHEN** a user who isn't the tool's owner tries to approve or decline a request on it
- **THEN** the operation fails with `NOT_FOUND`

#### Scenario: Admin cannot approve on behalf of an owner
- **WHEN** an admin tries to approve a request on a tool they don't own
- **THEN** the operation fails with `NOT_FOUND`

### Requirement: Non-disclosure of foreign resources
When a caller isn't allowed to see a listing or loan, the system SHALL respond with `NOT_FOUND`, the same response as for an identifier that doesn't exist, so that resources can't be enumerated.

#### Scenario: Probing another user's loan
- **WHEN** a user requests the details or activity of a loan where they are neither owner nor borrower, and they aren't an admin
- **THEN** the response is `NOT_FOUND`, the same as for an identifier that doesn't exist

### Requirement: Admin-only operations
Neighbourhood admin operations SHALL fail with `FORBIDDEN` when the caller is an active member of the neighbourhood but neither its `admin` nor a platform admin. These operations are:
- remove any listing
- list all loans
- set Trusted Lender
- manage members and roles
- moderate chat
- view the dashboard
- view automation failures
- re-queue failed deliveries

Platform operations SHALL fail with `FORBIDDEN` for anyone who isn't a platform admin.

#### Scenario: Member calls an admin operation
- **WHEN** a user with role `member` in a neighbourhood invokes any admin operation for that neighbourhood
- **THEN** it fails with `FORBIDDEN` and no data is returned or changed

#### Scenario: Member opens the admin page
- **WHEN** a `member` opens `/n/<slug>/admin`
- **THEN** no admin data is shown

#### Scenario: Neighbourhood admin calls a platform operation
- **WHEN** a neighbourhood admin who isn't a platform admin creates a neighbourhood or grants platform admin
- **THEN** it fails with `FORBIDDEN`

### Requirement: Uniform error contract
Backend operations SHALL report failures with a machine-readable code from this fixed set: `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `INVALID_INPUT`, `CONFLICT`, `RATE_LIMITED`. Each comes with a human-readable message that contains no secrets or other users' data.

#### Scenario: Invalid input
- **WHEN** an operation receives a field outside its allowed length or enum
- **THEN** it fails with `INVALID_INPUT` and a message naming the field
