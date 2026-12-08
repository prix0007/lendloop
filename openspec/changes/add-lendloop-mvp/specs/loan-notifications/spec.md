# Spec Delta

## Purpose

Keeps owners and borrowers informed of every change to a loan by sending a minimal, signed event to the automation service. The automation service then notifies the right person.

## ADDED Requirements

### Requirement: Loan events are emitted for every lifecycle change
The system SHALL emit exactly one loan event per loan creation or status change, of type `loan.requested`, `loan.approved`, `loan.declined`, `loan.cancelled` or `loan.returned`. The event is recorded in the same transaction as the change, so a change is never committed without its event, and an event never exists without its change.

#### Scenario: Event recorded atomically
- **WHEN** a loan is approved
- **THEN** exactly one `loan.approved` event is queued for delivery in the same transaction

#### Scenario: Rolled-back change emits nothing
- **WHEN** an approval fails with `CONFLICT`
- **THEN** no event is queued

### Requirement: Recipient selection
Each event SHALL name one recipient:
- the tool owner for `loan.requested` and `loan.cancelled`
- the borrower for `loan.approved`, `loan.declined` and `loan.returned`

#### Scenario: Request notifies owner
- **WHEN** a borrower requests a tool
- **THEN** the event's recipient is the tool's owner

#### Scenario: Decision notifies borrower
- **WHEN** the owner declines a request
- **THEN** the event's recipient is the borrower

### Requirement: Minimal event payload
The payload delivered to the automation service SHALL contain only these fields:
- event ID (UUID)
- type
- occurred-at timestamp
- loan ID, start date and end date
- tool name
- neighbourhood name
- recipient email and first name
- actor first name

It MUST NOT contain any other personal data, the tool description, or any field about users other than the recipient and the actor.

#### Scenario: Payload field allow-list
- **WHEN** any loan event is delivered
- **THEN** the JSON body contains exactly `eventId`, `type`, `occurredAt`, `loan{id,startDate,endDate}`, `tool{name}`, `neighbourhood{name}`, `recipient{email,firstName}` and `actor{firstName}`

### Requirement: Signed delivery to the automation webhook
Each event SHALL be delivered by HTTPS POST to the configured automation webhook URL, signed as defined by `integration-security`, and carrying the event ID as its idempotency key. Any 2xx response SHALL count as delivered.

#### Scenario: Successful delivery
- **WHEN** the automation webhook returns 202 for an event
- **THEN** the event is marked delivered and isn't sent again

### Requirement: Recipient is notified
The automation workflow SHALL verify the event's signature, acknowledge it with 202, and send a notification to the recipient that says what happened, names the tool and gives the dates. It sends through the mock channel (a logged message) by default, or by email when email delivery is configured.

#### Scenario: Mock channel
- **GIVEN** email delivery isn't configured
- **WHEN** a valid `loan.approved` event arrives
- **THEN** the workflow logs a notification addressed to the recipient's first name and email, naming the tool and the dates

#### Scenario: Email channel
- **GIVEN** email delivery is configured
- **WHEN** a valid event arrives
- **THEN** an email is sent to the recipient's address

#### Scenario: Invalid signature
- **WHEN** an event arrives with a bad or missing signature
- **THEN** the workflow responds 401 and sends no notification

### Requirement: Notification outcome is recorded
After it tries to notify, the workflow SHALL report the outcome (`sent` or `failed`, plus the channel) to the backend with the idempotency key `notify:<eventId>`, so the outcome appears in the loan's activity.

#### Scenario: Outcome write-back
- **WHEN** a notification is sent for event E
- **THEN** the loan's activity shows one `notification` entry with status `sent` for key `notify:E`

### Requirement: Duplicate deliveries are harmless
Event delivery is at-least-once. Receiving the same event ID more than once SHALL NOT create more than one activity record for it.

#### Scenario: Redelivered event
- **WHEN** the same event is delivered twice
- **THEN** the loan's activity contains a single entry for `notify:<eventId>`
