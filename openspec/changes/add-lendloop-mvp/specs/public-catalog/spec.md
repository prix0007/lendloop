# Spec Delta

## Purpose

Introduces LendLoop to anonymous visitors and shows which tools can be borrowed, without exposing any personal or listing details beyond a tool's name and category.

## ADDED Requirements

### Requirement: Public catalog respects neighbourhood settings
The landing page catalog SHALL include available tools only from neighbourhoods whose "public catalog" setting is on. Each such neighbourhood SHALL also have a public catalog page at `/n/<slug>` showing its name and its available tools. A neighbourhood with the setting off SHALL respond to `/n/<slug>` for anonymous visitors exactly as an unknown slug would.

#### Scenario: Private neighbourhood excluded
- **GIVEN** neighbourhood A with the public catalog on and B with it off
- **WHEN** a visitor opens `/`
- **THEN** only A's available tools are listed

#### Scenario: Private neighbourhood page
- **WHEN** an anonymous visitor opens `/n/<slug>` for B
- **THEN** they get the same not-found page as for a slug that doesn't exist

### Requirement: Branded landing page
The public landing page SHALL display the name "LendLoop" and the tagline "Borrow what you need. Lend what you don't." to every visitor, signed in or not.

#### Scenario: Anonymous visitor opens the landing page
- **WHEN** a visitor without a session opens `/`
- **THEN** the page shows "LendLoop" and the tagline
- **AND** the page loads without requiring authentication

### Requirement: Public list of available tools
The landing page SHALL show a read-only list of tools that are currently available. A tool is available when its listing is active and it is not lent out today (an approved, unreturned loan whose start date is today or earlier).

#### Scenario: Active, unlent tool is listed
- **GIVEN** an active listing with no approved, unreturned loan that has started
- **WHEN** a visitor opens `/`
- **THEN** the tool appears in the public list

#### Scenario: Tool on loan today is hidden
- **GIVEN** an active listing with an approved, unreturned loan whose start date is today or earlier
- **WHEN** a visitor opens `/`
- **THEN** the tool does not appear in the public list

#### Scenario: Deleted or removed tool is hidden
- **GIVEN** a listing that its owner deleted or an admin removed
- **WHEN** a visitor opens `/`
- **THEN** the tool does not appear in the public list

#### Scenario: Future approved loan does not hide the tool
- **GIVEN** an active listing whose only approved loan starts after today
- **WHEN** a visitor opens `/`
- **THEN** the tool appears in the public list

### Requirement: Public data is limited to name and category
Each item the public catalog returns SHALL contain exactly two fields, the tool's name and its category. It MUST NOT contain identifiers, owner details, description, condition or loan data.

#### Scenario: Public response shape
- **WHEN** the public catalog data is requested without authentication
- **THEN** every item has exactly the keys `name` and `category`

#### Scenario: Public list is bounded
- **GIVEN** more than 200 available tools exist
- **WHEN** the public catalog data is requested
- **THEN** at most 200 items are returned

### Requirement: Sign-in entry point
The landing page SHALL show a "Sign in to lend or borrow" button to anonymous visitors that starts the sign-in flow. Signed-in visitors SHALL see an "Open LendLoop" link to the app instead.

#### Scenario: Anonymous visitor starts sign-in
- **WHEN** an anonymous visitor clicks "Sign in to lend or borrow"
- **THEN** the sign-in flow opens

#### Scenario: Signed-in visitor sees the app link
- **GIVEN** a visitor with a valid session
- **WHEN** they open `/`
- **THEN** an "Open LendLoop" link is shown instead of the sign-in button. It leads to the tools page of the visitor's last active neighbourhood, or to the join page if they have no membership.
