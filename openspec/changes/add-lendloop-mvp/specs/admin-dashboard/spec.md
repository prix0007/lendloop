# Spec Delta

## Purpose

Gives admins a live, at-a-glance view of lending activity and automation health for their neighbourhood, or across the whole platform, so that problems are spotted and acted on quickly.

## ADDED Requirements

### Requirement: Neighbourhood dashboard
Neighbourhood admins SHALL have a dashboard for their neighbourhood showing:
- active members, and pending memberships
- active listings
- loans by status (`pending`, `approved`, `returned`, `declined`, `cancelled`)
- loans currently on loan, and loans overdue
- new loan requests in the last 7 days
- reminders sent in the last 7 days
- automation health: failed outbound deliveries, workflow errors in the last 7 days, and when the last reminder run happened

#### Scenario: Dashboard figures
- **GIVEN** a neighbourhood with 12 active members, 2 pending, 30 active listings, 3 overdue loans and 1 failed delivery
- **WHEN** its admin opens the dashboard
- **THEN** it shows exactly those figures

#### Scenario: Member cannot open the dashboard
- **WHEN** a `member` opens the neighbourhood dashboard
- **THEN** no dashboard data is returned, and the query fails with `FORBIDDEN`

### Requirement: Platform dashboard
Platform admins SHALL have a platform dashboard showing:
- the total number of neighbourhoods and of users
- the same lending and automation figures, totalled across all neighbourhoods
- a per-neighbourhood table, which can be sorted by overdue loans and by automation failures

#### Scenario: Cross-tenant totals
- **GIVEN** neighbourhoods A and B with 2 and 5 overdue loans
- **WHEN** a platform admin opens the platform dashboard
- **THEN** total overdue is 7, and the per-neighbourhood table shows A: 2 and B: 5

### Requirement: Live updates
Dashboard figures SHALL update without a page reload within 5 seconds of the underlying change.

#### Scenario: New request appears live
- **GIVEN** an admin viewing the neighbourhood dashboard
- **WHEN** a member creates a borrow request
- **THEN** the pending and "requests in last 7 days" counts go up within 5 seconds, without a reload

### Requirement: Drill-down from figures
Each dashboard figure SHALL link to the matching filtered list: overdue loans, pending memberships, failed automation, or the audit log.

#### Scenario: Drill into overdue loans
- **WHEN** an admin clicks the overdue figure
- **THEN** the loans view opens, filtered to overdue loans in that neighbourhood

### Requirement: Dashboard data minimisation
Dashboard figures SHALL be counts and timestamps only. The per-neighbourhood table SHALL show neighbourhood names and counts, and no member names or emails.

#### Scenario: No personal data in aggregates
- **WHEN** the dashboard data is fetched
- **THEN** it contains no email address and no message content

### Requirement: Dashboard performance
Dashboard figures SHALL be served from incrementally maintained counters, not by scanning every record. A dashboard SHALL load in under one second for a neighbourhood with 10,000 loans.

#### Scenario: Large neighbourhood
- **GIVEN** a neighbourhood with 10,000 loans
- **WHEN** its admin opens the dashboard
- **THEN** every figure loads within one second and matches a full recount
