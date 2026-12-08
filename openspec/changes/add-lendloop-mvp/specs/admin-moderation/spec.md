# Spec Delta

## Purpose

Gives neighbourhood admins, and platform admins in oversight, the tools to moderate a neighbourhood: removing listings, overseeing its loans and recognising reliable lenders. Every privileged action is recorded in an audit trail.

## ADDED Requirements

### Requirement: Admin removes any listing
A neighbourhood admin SHALL be able to remove any listing in their neighbourhood by giving a reason of 1–200 characters. A platform admin can do the same in any neighbourhood. Removal SHALL deactivate the listing, record which admin removed it and why, and decline its pending requests as described for withdrawn listings.

#### Scenario: Admin removes a listing
- **WHEN** an admin removes another user's listing with a reason
- **THEN** the listing no longer appears in any catalog or browse view
- **AND** the removing admin and the reason are recorded

#### Scenario: Missing reason
- **WHEN** an admin removes a listing without a reason
- **THEN** the operation fails with `INVALID_INPUT`

### Requirement: Admin views all loans
A neighbourhood admin SHALL be able to list every loan in their neighbourhood, newest first and optionally filtered by status or by overdue. A platform admin can list the loans of any neighbourhood. Each loan shows the tool name, the owner's and borrower's first names, the dates, the status and an overdue indicator. Results are paginated.

#### Scenario: Filter by status
- **WHEN** an admin filters the loans view by `approved`
- **THEN** only approved loans are shown, and overdue ones are flagged

### Requirement: Trusted Lender flag
A neighbourhood admin SHALL be able to turn the Trusted Lender flag on or off for any member of their neighbourhood. The flag belongs to the membership: it SHALL show as a badge on that member's listings in that neighbourhood only.

#### Scenario: Mark a lender as trusted
- **WHEN** an admin turns on Trusted Lender for a member
- **THEN** that member's listings in that neighbourhood show the Trusted Lender badge in the browse view

#### Scenario: Trust does not cross neighbourhoods
- **GIVEN** a user who is trusted in A and also a member of B
- **WHEN** someone browses B's tools
- **THEN** that user's listings in B show no Trusted Lender badge

#### Scenario: Revoke trusted status
- **WHEN** an admin turns Trusted Lender off
- **THEN** the badge no longer appears

### Requirement: Audit trail for state changes
The system SHALL write an audit entry for each of the following:
- every create, edit or delete of a listing
- every loan status change
- every admin action
- every role or membership change
- every chat moderation action
- every time a platform admin accesses a neighbourhood's data in oversight

Each entry records the actor (or "system"), the neighbourhood, the action, the target type and ID, and the time. Audit entries SHALL NOT be editable or deletable through any client-callable operation.

#### Scenario: Admin action is audited
- **WHEN** an admin removes a listing or changes Trusted Lender
- **THEN** an audit entry records the admin, the action, the target and the time

#### Scenario: Loan transition is audited
- **WHEN** a loan is approved
- **THEN** an audit entry records the owner as actor and the `pending` → `approved` transition
