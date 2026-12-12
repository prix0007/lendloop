# visual-design Specification

## Purpose

Defines the shared visual system so that every LendLoop page looks and behaves consistently.

## Requirements

### Requirement: Documented design tokens
The app SHALL take its colours, radii, shadow and type scale from `DESIGN.md`, applied through shared CSS variables.
- The primary accent SHALL give at least 4.5:1 contrast with its foreground text.
- The base font SHALL be Noto Sans, self-hosted (no third-party font origin).

#### Scenario: Pages render in Noto Sans
- **WHEN** any page loads
- **THEN** body text is set in Noto Sans, not a browser default serif

#### Scenario: Accent is accessible
- **WHEN** a primary button is rendered
- **THEN** its label meets WCAG AA contrast with the accent background

### Requirement: Consistent app shell and page headers
Every neighbourhood page SHALL use the shared shell and page-header pattern:
- **Navigation:**
  - every item has an icon and a text label
  - the current page is marked with `aria-current="page"`
  - admin pages are grouped separately from member pages
- **Page header:** each page starts with a heading, an optional one-line description and optional actions, aligned with the shell's content column.

#### Scenario: Admin links are grouped
- **WHEN** a neighbourhood admin views the navigation
- **THEN** Dashboard, Admin, Members and Audit appear in a separate admin group after the member pages

#### Scenario: Member sees no admin group
- **WHEN** a plain member views the navigation
- **THEN** no admin group is shown

### Requirement: Incoming requests cue
The "Incoming" navigation item SHALL show how many requests on the member's own tools in the current neighbourhood are still pending. The count SHALL be hidden at 0, shown exactly up to 99, and shown as "99+" above 99. It SHALL update live and carry an accessible label.

#### Scenario: Pending requests shown
- **WHEN** a member owns tools with 3 pending requests
- **THEN** the Incoming item shows "3" with the label "3 requests waiting for your decision"

#### Scenario: Large counts capped
- **WHEN** a member has more than 99 pending requests
- **THEN** the Incoming item shows "99+", and the server reads at most 100 rows to compute it

### Requirement: Welcoming join and public pages
The join page and the public neighbourhood page SHALL use the branded header. The join page SHALL accept a pasted invite link (or bare token) and explain how joining works. The public page SHALL offer a way in: sign-in for visitors, "Open <neighbourhood>" for members, and the join page for signed-in non-members. It SHALL still expose only tool names and categories.

#### Scenario: Pasting an invite link
- **WHEN** a user pastes a full invite link into the join page
- **THEN** they are taken to that invite's redemption page, and an invalid paste shows an inline error without navigating

#### Scenario: Member on the public page
- **WHEN** an active member opens `/n/<slug>`
- **THEN** an "Open <neighbourhood>" button links to the neighbourhood's tools page
