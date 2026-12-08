# Spec Delta

## Purpose

Lets signed-in neighbours publish the tools they're willing to lend, keep those listings up to date, and browse every active tool with its current availability.

## ADDED Requirements

### Requirement: Listings belong to one neighbourhood
Every listing SHALL belong to the neighbourhood that was active when it was created, and it never moves. Listings SHALL be visible and borrowable only inside that neighbourhood. Browse and "My listings" views SHALL show only the active neighbourhood's listings.

#### Scenario: Listing scoped to its neighbourhood
- **GIVEN** a user who is a member of A and B, and creates a listing while A is active
- **WHEN** they switch to B
- **THEN** the listing appears in neither B's browse view nor B's "My listings"

### Requirement: Create a listing
A signed-in user SHALL be able to create a listing with these fields:
- name: 1–80 characters after trimming
- category: one of `power_tools`, `hand_tools`, `garden`, `kitchen`, `camping`, `cleaning`, `automotive`, `other`
- condition: one of `new`, `good`, `fair`, `worn`
- description: 1–500 characters after trimming

The owner is always the caller.

#### Scenario: Valid listing is created
- **WHEN** a user submits a valid name, category, condition and description
- **THEN** an active listing owned by that user is created and shows in their listings

#### Scenario: Owner cannot be spoofed
- **WHEN** a user submits a listing that names another user as owner
- **THEN** the listing is either rejected or created with the caller as owner

#### Scenario: Invalid fields are rejected
- **WHEN** a user submits an empty name, a name over 80 characters, an unknown category or condition, or a description over 500 characters
- **THEN** the operation fails with `INVALID_INPUT` and no listing is created

### Requirement: Edit own listing
A listing's owner SHALL be able to change its name, category, condition and description, under the same validation rules as creation.

#### Scenario: Owner edits a listing
- **WHEN** the owner submits valid new values
- **THEN** the listing shows the new values

#### Scenario: Non-owner edit is refused
- **WHEN** a user who isn't the owner edits the listing
- **THEN** the operation fails with `NOT_FOUND`

### Requirement: Delete own listing
A listing's owner SHALL be able to delete it. Deletion SHALL deactivate the listing rather than erase it, so loan history is kept. Deletion SHALL be refused with `CONFLICT` while the tool has an approved loan that hasn't been returned.

#### Scenario: Owner deletes an idle listing
- **GIVEN** a listing with no approved, unreturned loan
- **WHEN** the owner deletes it
- **THEN** the listing no longer appears in any catalog or browse view
- **AND** its past loans remain visible to their participants

#### Scenario: Deletion blocked by an active loan
- **GIVEN** a listing with an approved, unreturned loan
- **WHEN** the owner deletes it
- **THEN** the operation fails with `CONFLICT` and the listing stays active

### Requirement: Pending requests are declined when a listing is withdrawn
When a listing is deleted by its owner or removed by an admin, every pending request on it SHALL change to `declined`. Each affected borrower SHALL get a decline notification.

#### Scenario: Withdrawal declines pending requests
- **GIVEN** a listing with two pending requests
- **WHEN** the listing is deleted
- **THEN** both requests are `declined`
- **AND** a `loan.declined` event is emitted for each one

### Requirement: Browse tools with availability
Signed-in users SHALL see every active listing. Each one shows its name, category, condition, description, the owner's first name, a Trusted Lender badge when the owner has that flag, and an availability status:
- `Available`
- `On loan until <end date>`: approved, unreturned, started, end date not yet passed
- `Overdue`: approved, unreturned, end date before today

#### Scenario: Availability statuses
- **GIVEN** three active tools: one idle, one on an approved loan from yesterday to tomorrow, and one on an approved, unreturned loan that ended yesterday
- **WHEN** a user opens `/n/<slug>/tools`
- **THEN** they are shown as `Available`, `On loan until <tomorrow>` and `Overdue`

#### Scenario: Trusted Lender badge
- **GIVEN** a tool whose owner is marked Trusted Lender
- **WHEN** a user opens `/n/<slug>/tools`
- **THEN** the tool shows a Trusted Lender badge

#### Scenario: Owner email is never shown
- **WHEN** a user browses tools owned by others
- **THEN** no owner email address appears in the page or in the data behind it

### Requirement: Filter by category
The browse view SHALL let the user filter the tool list by a single category or show all categories.

#### Scenario: Filter to one category
- **WHEN** a user selects the `garden` category
- **THEN** only active `garden` listings are shown

### Requirement: My listings view
Signed-in users SHALL have a "My listings" view that shows only their own active listings, with actions to create, edit and delete.

#### Scenario: Only own listings are shown
- **GIVEN** users A and B each own listings
- **WHEN** A opens `/n/<slug>/my-listings`
- **THEN** only A's listings are shown

### Requirement: Usable, accessible list states
Every list view SHALL show distinct loading, empty and error states. Every action SHALL confirm success or failure with a visible message. Every interactive control SHALL be keyboard-operable and have an accessible label.

#### Scenario: Empty state
- **GIVEN** a user with no listings
- **WHEN** they open `/n/<slug>/my-listings`
- **THEN** an empty state invites them to list their first tool

#### Scenario: Action feedback
- **WHEN** a create, edit or delete action finishes or fails
- **THEN** a message reports the result, and failures show the error message
