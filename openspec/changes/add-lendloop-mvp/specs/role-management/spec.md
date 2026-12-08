# Spec Delta

## Purpose

Lets authorised admins see and change who holds which role, at platform and neighbourhood level, through a UI. Guards stop anyone from locking out administration, and every change is audited.

## ADDED Requirements

### Requirement: Two-level role model
The system SHALL recognise two kinds of role:
- **Platform role:** a user-level flag that is either `platform_admin` or none.
- **Neighbourhood role:** one per membership, either `admin` or `member`.

A platform admin SHALL be able to see and moderate every neighbourhood. Neighbourhood roles grant powers only inside their own neighbourhood.

#### Scenario: Neighbourhood admin powers are scoped
- **GIVEN** a user who is admin of A and member of B
- **WHEN** they try an admin operation in B
- **THEN** the operation fails with `FORBIDDEN`

#### Scenario: Platform admin oversight
- **GIVEN** a platform admin who isn't a member of A
- **WHEN** they open A's admin dashboard or loans view
- **THEN** A's data is shown, and the access is audited

### Requirement: Neighbourhood roles UI
Neighbourhood admins SHALL have a Members page listing each member's first name, role, Trusted Lender flag, status and join date. It has actions to:
- promote a member to admin, or demote an admin to member
- toggle Trusted Lender
- approve or reject pending members
- remove a member

Platform admins SHALL have the same page for every neighbourhood.

#### Scenario: Promote a member
- **WHEN** a neighbourhood admin promotes a member of their own neighbourhood to admin
- **THEN** that membership's role becomes `admin`, and the member can open the neighbourhood's admin pages

#### Scenario: Member cannot open the roles UI
- **WHEN** a user with role `member` opens the Members page
- **THEN** no member-management data or actions are shown, and the underlying operations fail with `FORBIDDEN`

### Requirement: Platform roles UI
Platform admins SHALL have a Platform page with these actions:
- list neighbourhoods and their admins
- create neighbourhoods
- assign or revoke a neighbourhood's admins
- grant or revoke `platform_admin` for any user, searched by email

#### Scenario: Assign the first neighbourhood admin
- **GIVEN** a new neighbourhood with no members
- **WHEN** a platform admin assigns an existing user as its admin
- **THEN** that user gets an active `admin` membership in the neighbourhood

#### Scenario: Grant platform admin
- **WHEN** a platform admin grants `platform_admin` to another user
- **THEN** that user can open the Platform page

### Requirement: Administrative lock-out guards
The system SHALL refuse with `CONFLICT` any role change, removal or departure that would leave either of these with no admin:
- a neighbourhood that still has active members
- the platform

#### Scenario: Demote the last neighbourhood admin
- **GIVEN** a neighbourhood whose only admin is U
- **WHEN** anyone demotes U to member
- **THEN** the operation fails with `CONFLICT`

#### Scenario: Revoke the last platform admin
- **GIVEN** exactly one platform admin
- **WHEN** they revoke their own `platform_admin`
- **THEN** the operation fails with `CONFLICT`

### Requirement: Bootstrap of the first platform admin
The first platform admin SHALL be assigned only by an operator command, restricted to an allow-list of emails in the deployment configuration. No client-callable operation SHALL let a user grant themselves any role.

#### Scenario: Self-promotion attempt
- **WHEN** a member calls any role operation targeting themselves without the required admin role
- **THEN** it fails with `FORBIDDEN` and nothing changes

### Requirement: Role changes are audited
Every role grant, role revocation, Trusted Lender change, membership approval, rejection and removal SHALL write an audit entry. The entry records the actor, the target user, the neighbourhood (where there is one), the old and new values, and the time. Admins SHALL be able to view the audit entries in their scope, newest first.

#### Scenario: Audit of a promotion
- **WHEN** an admin promotes a member
- **THEN** an audit entry records the actor, the target, the neighbourhood, `member` → `admin`, and the time

#### Scenario: Viewing role history
- **WHEN** a neighbourhood admin opens the audit view
- **THEN** they see their own neighbourhood's role and membership entries only

### Requirement: Role changes take effect immediately
A role change SHALL apply to the very next operation the affected user makes. Open sessions SHALL lose access to admin pages without signing out.

#### Scenario: Demoted admin loses access live
- **GIVEN** an admin with the admin page open
- **WHEN** another admin demotes them
- **THEN** their next admin operation fails with `FORBIDDEN`, and the admin view stops showing admin data
