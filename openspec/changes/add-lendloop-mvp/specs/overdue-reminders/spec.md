# Spec Delta

## Purpose

Nudges borrowers to return tools that are past due. A daily automated run fetches overdue loans, reminds each borrower once a day, and records the outcome so that retries never send duplicates.

## ADDED Requirements

### Requirement: Daily overdue run
The automation service SHALL run the overdue-reminder workflow once a day at 09:00 UTC. Operators SHALL also be able to trigger it manually.

#### Scenario: Scheduled run
- **WHEN** the clock reaches 09:00 UTC
- **THEN** the overdue-reminder workflow starts

### Requirement: Overdue loans endpoint
The backend SHALL expose a signed, read-only HTTPS endpoint that lists overdue loans. A loan is overdue when its status is `approved`, it hasn't been returned, and its end date is before today (UTC). For each loan the endpoint returns:
- the loan ID
- the tool name
- the end date
- the number of days overdue
- the borrower's email and first name

A call returns at most 200 loans. Unsigned or invalid requests SHALL get HTTP 401.

#### Scenario: Overdue loan is listed
- **GIVEN** an approved, unreturned loan that ended 3 days ago
- **WHEN** the endpoint is called with a valid signature
- **THEN** the loan is listed with `daysOverdue` = 3

#### Scenario: Returned or not-yet-due loans are excluded
- **GIVEN** a returned loan that ended last week, and an approved loan that ends today
- **WHEN** the endpoint is called
- **THEN** neither loan is listed

#### Scenario: Unsigned call
- **WHEN** the endpoint is called without a valid signature
- **THEN** it responds 401 and returns no loan data

### Requirement: One reminder per loan per day
The overdue endpoint SHALL leave out loans that already have a `sent` reminder recorded for today's date. That way, running the workflow again on the same day sends nothing new.

#### Scenario: Re-running the workflow
- **GIVEN** the workflow already ran today and recorded a `sent` reminder for loan L
- **WHEN** the workflow runs again today
- **THEN** loan L isn't returned by the endpoint and gets no second reminder

#### Scenario: Next day reminder
- **GIVEN** loan L got a reminder yesterday and is still overdue
- **WHEN** today's run happens
- **THEN** loan L gets one reminder today

### Requirement: Borrower reminder
For each overdue loan, the workflow SHALL send the borrower a reminder that names the tool, its due date and the number of days overdue. It sends through the mock channel by default, or by email when configured.

#### Scenario: Reminder sent
- **WHEN** the workflow processes an overdue loan
- **THEN** a reminder addressed to the borrower is sent through the active channel

### Requirement: Idempotent reminder write-back
After each reminder attempt, the workflow SHALL report the outcome to the backend through a signed endpoint, with the idempotency key `reminder:<loanId>:<YYYY-MM-DD>`, the status `sent` or `failed`, and the channel. The backend SHALL store at most one record per key. If a key arrives again, the backend SHALL answer `duplicate` and change nothing. The only exception is a `failed` record that receives `sent`, which is upgraded to `sent`.

#### Scenario: First write-back
- **WHEN** a reminder write-back arrives with a new key
- **THEN** one reminder record is created and the response is `created`

#### Scenario: Retried write-back
- **WHEN** the same write-back is posted again
- **THEN** no new record is created and the response is `duplicate`

#### Scenario: Failure then success
- **GIVEN** a `failed` reminder record for key K
- **WHEN** a `sent` write-back arrives for key K
- **THEN** the record becomes `sent` and no second record exists

### Requirement: Failed sends are recorded
If a reminder can't be sent after the node's retries, the workflow SHALL still write the outcome back as `failed` with a short reason. The loan stays eligible for a reminder on that day's later runs.

#### Scenario: Send failure
- **WHEN** the reminder channel fails for loan L
- **THEN** a `failed` reminder record exists for L today
- **AND** L is still returned by the overdue endpoint on a later run that day
