# onboarding-tour Specification

## Purpose

Introduces a short first-run tour that shows new members where to borrow, lend and talk.

## Requirements

### Requirement: First-run tour
The first time a signed-in member opens a neighbourhood, the app SHALL show a guided tour.
- **Steps:** welcome, browse tools, list a tool, my requests and incoming, chat, switch neighbourhood, and (for neighbourhood admins only) the admin area.
- **Content:** each step names the feature and highlights it on the page.

#### Scenario: New member sees the tour
- **GIVEN** a member who has never finished or skipped the tour
- **WHEN** they open any page of a neighbourhood
- **THEN** the tour's welcome step is shown

#### Scenario: Admin-only step
- **WHEN** a plain member takes the tour
- **THEN** it has no admin step
- **AND** a neighbourhood admin's tour does include it

### Requirement: Tour completion is remembered per user
Finishing or skipping the tour SHALL record `tourCompletedAt` on the user's record through `users:completeTour`.
- `users:completeTour` SHALL require an authenticated identity and SHALL be idempotent.
- `users.me` SHALL expose `tourCompleted`.
- A member who has completed the tour SHALL NOT see it again automatically, on any device.

#### Scenario: Skipped tour does not return
- **GIVEN** a member who skipped the tour
- **WHEN** they sign in again on another device
- **THEN** the tour does not start automatically

#### Scenario: Anonymous call is rejected
- **WHEN** `users:completeTour` is called without an identity
- **THEN** it fails with `UNAUTHENTICATED`

### Requirement: Tour is accessible and replayable
The tour SHALL be usable by keyboard and screen reader.
- Focus moves to the step.
- Each step announces its position ("Step 2 of 6").
- Esc skips the tour.
- Back, Next and Done are buttons.

A help control in the shell SHALL replay the tour at any time without changing the stored completion.

#### Scenario: Keyboard dismissal
- **WHEN** the member presses Esc during the tour
- **THEN** the tour closes and is recorded as completed

#### Scenario: Replay from help
- **WHEN** the member activates "Take the tour"
- **THEN** the tour starts again from the welcome step
