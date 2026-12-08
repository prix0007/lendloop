# Spec Delta

## Purpose

Governs how neighbours borrow tools from each other, from the borrow request through the owner's decision and the loan itself to its return, with the guarantees that stop double-booking.

## ADDED Requirements

### Requirement: Loans stay within one neighbourhood
A loan SHALL belong to its tool's neighbourhood. The borrower SHALL be an active member of that neighbourhood when they make the request. Loan views SHALL show only loans in the active neighbourhood. If either party later leaves, the loan's history SHALL still be visible to whichever party remains a member, and to admins.

#### Scenario: Non-member cannot borrow
- **WHEN** a user who isn't an active member of a tool's neighbourhood tries to borrow it
- **THEN** the operation fails with `NOT_FOUND`

### Requirement: Request to borrow
A signed-in user SHALL be able to request an active tool they don't own for a date range, given as UTC calendar dates in `YYYY-MM-DD` format. The request is created with status `pending`.

#### Scenario: Valid request
- **GIVEN** an active tool owned by someone else
- **WHEN** a user requests it from tomorrow to 3 days later
- **THEN** a `pending` loan is created with that user as borrower and the tool's owner as owner
- **AND** a `loan.requested` event is emitted for the owner

#### Scenario: Borrowing own tool is refused
- **WHEN** an owner requests their own tool
- **THEN** the operation fails with `INVALID_INPUT`

#### Scenario: Inactive tool is refused
- **WHEN** a user requests a deleted or removed tool
- **THEN** the operation fails with `NOT_FOUND`

### Requirement: Date range validation
A request SHALL satisfy every one of these rules, or it fails with `INVALID_INPUT`:
- the start date is today or later
- the end date is on or after the start date
- the range is 30 days or less, inclusive
- the start date is at most 90 days after today

#### Scenario: Start date in the past
- **WHEN** a user requests a tool with a start date before today
- **THEN** the operation fails with `INVALID_INPUT`

#### Scenario: End before start
- **WHEN** the end date is before the start date
- **THEN** the operation fails with `INVALID_INPUT`

#### Scenario: Range too long
- **WHEN** the range covers 31 days
- **THEN** the operation fails with `INVALID_INPUT`

#### Scenario: Start too far ahead
- **WHEN** the start date is 91 days after today
- **THEN** the operation fails with `INVALID_INPUT`

### Requirement: One pending request per tool per borrower
A user SHALL NOT have more than one `pending` request on the same tool at a time.

#### Scenario: Duplicate pending request
- **GIVEN** a user with a pending request on a tool
- **WHEN** they request the same tool again
- **THEN** the operation fails with `CONFLICT`

### Requirement: Request rate limit
The system SHALL refuse a user's borrow requests with `RATE_LIMITED` once they have made 10 in the past hour.

#### Scenario: Eleventh request within an hour
- **GIVEN** a user who made 10 borrow requests in the past hour
- **WHEN** they make another request
- **THEN** the operation fails with `RATE_LIMITED` and no loan is created

### Requirement: Owner decides requests
Only the tool's owner SHALL be able to approve or decline a `pending` request. Approving sets the status to `approved` and declining sets it to `declined`. Both record the decision time and emit the matching event to the borrower.

#### Scenario: Owner approves
- **WHEN** the owner approves a pending request that doesn't overlap anything
- **THEN** the loan becomes `approved`
- **AND** a `loan.approved` event is emitted for the borrower

#### Scenario: Owner declines
- **WHEN** the owner declines a pending request
- **THEN** the loan becomes `declined`
- **AND** a `loan.declined` event is emitted for the borrower

### Requirement: No overlapping approved loans
An approval SHALL fail with `CONFLICT` if the request's dates overlap any other `approved` loan on the same tool that hasn't been returned. Two ranges overlap when each one's start is on or before the other's end. The check MUST hold even when approvals happen at the same time. Other pending requests aren't changed by an approval.

#### Scenario: Overlapping approval refused
- **GIVEN** an approved loan on a tool from the 10th to the 12th
- **WHEN** the owner approves a pending request on the same tool from the 12th to the 14th
- **THEN** the operation fails with `CONFLICT` and the request stays `pending`

#### Scenario: Adjacent ranges allowed
- **GIVEN** an approved loan from the 10th to the 12th
- **WHEN** the owner approves a request from the 13th to the 15th
- **THEN** the approval succeeds

#### Scenario: Concurrent approvals
- **GIVEN** two overlapping pending requests on one tool
- **WHEN** both are approved at the same moment
- **THEN** exactly one approval succeeds and the other fails with `CONFLICT`

### Requirement: Borrower cancels a pending request
The borrower SHALL be able to cancel their own `pending` request, which sets it to `cancelled` and emits `loan.cancelled` to the owner.

#### Scenario: Borrower cancels
- **WHEN** the borrower cancels a pending request
- **THEN** the loan becomes `cancelled`
- **AND** a `loan.cancelled` event is emitted for the owner

#### Scenario: Others cannot cancel
- **WHEN** someone other than the borrower cancels the request
- **THEN** the operation fails with `NOT_FOUND`

### Requirement: Owner marks a loan returned
Only the tool's owner SHALL be able to mark an `approved` loan as returned. This sets the status to `returned`, records the return time, and emits `loan.returned` to the borrower.

#### Scenario: Owner marks returned
- **WHEN** the owner marks an approved loan returned
- **THEN** the loan becomes `returned` with a return time
- **AND** the tool shows as `Available` again

#### Scenario: Borrower cannot mark returned
- **WHEN** the borrower tries to mark the loan returned
- **THEN** the operation fails with `NOT_FOUND`

### Requirement: Loan state machine
The loan status SHALL change only as follows: `pending` → `approved`, `declined` or `cancelled`, and `approved` → `returned`. Any other transition SHALL fail with `CONFLICT` and leave the loan unchanged. "On loan" and "Overdue" are derived from the dates and are never stored as statuses.

#### Scenario: Illegal transition
- **WHEN** the owner tries to approve a loan that is already `declined`, or to mark a `pending` loan returned
- **THEN** the operation fails with `CONFLICT`

### Requirement: My requests view
Signed-in users SHALL have a "My requests" view of the loans they've requested. Each loan shows its tool name, dates, status and recent automation activity. Pending requests have a cancel action.

#### Scenario: Borrower sees own requests only
- **WHEN** a user opens `/n/<slug>/my-requests`
- **THEN** only loans where they're the borrower are shown, newest first

### Requirement: Incoming requests view
Signed-in users SHALL have an "Incoming requests" view of loans on their own tools, grouped by status. Pending loans show approve and decline actions, and approved loans show a "mark returned" action.

#### Scenario: Owner sees incoming requests only
- **WHEN** a user opens `/n/<slug>/incoming`
- **THEN** only loans on tools they own are shown, grouped as pending, approved and closed
