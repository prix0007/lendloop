# Design

## Context
The MVP UI uses default shadcn tokens. `--font-sans` points at itself, so text falls back to the browser's serif font. There is no first-run guidance.

## Goals / Non-Goals
- **Goals:**
  - a consistent, warm visual system with the Noto Sans font
  - a calmer navigation
  - a first-run tour that never blocks a returning user
- **Non-goals:**
  - dark-mode redesign (the tokens are kept, but not tuned)
  - new product features
  - copying any brand's identity

## Decisions

### V1. Design source
`DESIGN.md` in the repo root comes from the getdesign `airbnb` template (getdesign@0.6.27), rewritten for LendLoop.
- **Kept from the template:**
  - white canvas
  - ink `#222222`
  - muted `#6a6a6a`
  - hairline `#dddddd`
  - soft surface `#f7f7f7`
  - 8px button radius, 14px card radius, pill chips
  - one soft shadow tier
- **Changed:**
  - the accent is darkened from `#ff385c` (3.5:1) to `#d9154c` (5.05:1 with white)
  - the font is Noto Sans (via `next/font`, self-hosted, so the CSP needs no new origins)

### V2. Tokens through shadcn variables
The new values are mapped onto the existing CSS variables (`--primary`, `--border`, `--radius`, …), so every component picks them up without per-file colour edits.

### V3. Shell
- Each nav item has an icon.
- The active item is ink with a 2px accent underline.
- Admin items are a separate group after a divider.
- `NavItem` gains optional `icon`, `group` and `tourId` fields. The accessible names stay the same, because e2e tests depend on them.

### O1. Tour state on the server
- **Storage:** `users.tourCompletedAt?: number`.
  - On the server rather than in `localStorage`, so a member sees the tour once on any device.
  - It isn't personal data, so data minimisation is unaffected.
- **Exposure:** `users.me` returns `tourCompleted: boolean`.
- **Mutation:** `users:completeTour` (tier `identity`) is idempotent. A replay doesn't touch the server.

### O2. Tour mechanics
- **No new dependency:** a small client component.
- **Targets:** it anchors to `[data-tour=…]` elements in the shell and highlights each with a cut-out scrim.
- **Accessibility:**
  - focus moves into the step card
  - Esc skips the tour
  - Back, Next and Skip are real buttons
  - each step announces "Step n of m"
- **When it starts:** the first time a member opens any neighbourhood page and `tourCompleted` is false.
- **Platform admin in oversight:** no tour.

## Risks / Trade-offs
- **The scrim would block e2e clicks for fresh test users.** The sign-in helper dismisses the tour once; the dismissal persists on the server.
