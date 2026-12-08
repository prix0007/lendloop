# Spec Delta

## Purpose

Makes sure that automation between LendLoop and its workflow service never fails silently. Deliveries are retried, failures are captured and shown to admins, and each loan shows its recent automation history.

## ADDED Requirements

### Requirement: Outbound delivery retries with backoff
When a loan event isn't acknowledged with a 2xx within 10 seconds, the backend SHALL retry it after 1 minute, 5 minutes, 30 minutes, 2 hours and 6 hours. If the last retry also fails, the backend SHALL mark the event `failed`, record the last error, and stop retrying.

#### Scenario: Transient outage recovers
- **GIVEN** the automation webhook is down for 3 minutes
- **WHEN** a loan event is emitted
- **THEN** the first attempt fails and a later retry delivers the event
- **AND** the event is marked delivered with its attempt count recorded

#### Scenario: Permanent failure surfaces
- **GIVEN** the automation webhook rejects every attempt
- **WHEN** all retries are used up
- **THEN** the event is marked `failed` with its last error and appears in the admin failure view

### Requirement: Stuck deliveries are recovered
The backend SHALL check every 10 minutes for events that are still pending after their next attempt was due, and deliver them. This way, an event whose scheduled retry was lost is still sent.

#### Scenario: Lost retry
- **GIVEN** an event still pending 15 minutes past its next attempt time
- **WHEN** the periodic sweep runs
- **THEN** the event is delivered

### Requirement: Workflow node retries and error workflow
Every automation workflow node that calls the network SHALL retry 3 times, 5 seconds apart. Every workflow SHALL name an error workflow that runs on any unhandled failure.

#### Scenario: Error workflow fires
- **WHEN** a workflow execution fails after its node retries
- **THEN** the error workflow runs for that execution

### Requirement: Workflow errors are recorded in the app
The error workflow SHALL report each failed execution to a signed backend endpoint with the idempotency key `n8n-error:<executionId>`. The report contains:
- the workflow name
- the execution ID
- the last node executed
- a message of at most 500 characters containing no payload data or personal data

The backend SHALL store at most one record per key.

#### Scenario: Error captured once
- **WHEN** the error workflow reports execution X twice
- **THEN** exactly one workflow-error record exists for `n8n-error:X`

#### Scenario: Error message is redacted
- **WHEN** a failure message contains an email address
- **THEN** the stored message doesn't contain it

### Requirement: Admin failure view
Neighbourhood admins SHALL be able to see failed outbound events and recorded workflow errors for their own neighbourhood. Platform admins SHALL see them for every neighbourhood, including workflow errors that can't be tied to a neighbourhood. Both lists are newest first, and each item shows its time, type and reason. Admins SHALL be able to re-queue a failed outbound event, which resets its retry schedule.

#### Scenario: Failures are tenant-scoped
- **GIVEN** failed events in neighbourhoods A and B
- **WHEN** an admin of A opens the failure view
- **THEN** only A's failures are shown

#### Scenario: Re-queue a failed event
- **GIVEN** a failed outbound event
- **WHEN** an admin re-queues it and the webhook is reachable
- **THEN** the event is delivered and leaves the failure view

### Requirement: Per-loan automation activity
Each loan in "My requests", "Incoming requests" and the admin loans view SHALL show its most recent automation activity, using relative times: notification sent or failed, reminder sent or failed, and pending or failed delivery. Examples: "Owner notified · 3 h ago", "Reminder sent · 2 days ago". Only the loan's owner, its borrower and admins SHALL see it.

#### Scenario: Reminder activity shown
- **GIVEN** a `sent` reminder recorded 2 days ago for a loan
- **WHEN** the borrower opens "My requests"
- **THEN** the loan shows "Reminder sent · 2 days ago"

#### Scenario: Delivery problem shown
- **GIVEN** a loan event that is being retried
- **WHEN** the owner opens "Incoming requests"
- **THEN** the loan shows that notification delivery is retrying

#### Scenario: Activity is private to participants
- **WHEN** a user who isn't the owner, the borrower or an admin requests a loan's activity
- **THEN** the response is `NOT_FOUND`
