# Spec Delta

## Purpose

Defines the shared visual system so that every LendLoop page looks and behaves consistently.

## ADDED Requirements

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
