# Proposal

## Why

After using the MVP, the owner found the interface clunky:
- The app renders in the browser's default serif font, because the font variable referenced itself.
- Nine flat text tabs mix everyday and admin pages.
- Cards have no visual anchor, and page spacing is inconsistent.
- The landing page shows raw category keys.

New members also get no orientation after signing in, so they don't know where to list, borrow or chat.

## What Changes

- **Design system:** adopt a documented `DESIGN.md` derived from the getdesign "airbnb" template, a warm and rounded marketplace system that suits neighbours lending to each other.
  - Only the visual system is used. LendLoop has its own name and mark, and no third-party branding.
  - The accent is tuned to `#d9154c` so that white text meets WCAG AA.
  - The font is **Noto Sans**.
- **UX refinements:**
  - an app shell with icons, an underlined active tab and admin pages grouped apart
  - one page-header pattern (title, description, actions) with consistent spacing
  - tool cards with a category icon and a quieter Trusted Lender badge
  - a landing hero with "how it works" and human-readable category labels
- **Onboarding tour:** a short, skippable, keyboard-accessible tour that starts the first time a signed-in member opens a neighbourhood. It highlights browsing tools, listing a tool, requests, chat, switching neighbourhoods and, for admins, the admin area. Completion is stored on the user record, so it shows once per person on any device. A help button replays it.

## Capabilities

### New Capabilities
- `visual-design`: the design tokens, typography and shell layout rules that every page follows.
- `onboarding-tour`: the first-run tour, when it shows, how it's dismissed, and how it's replayed.

### Modified Capabilities
- None. The user record gains one optional field, `tourCompletedAt`, defined in `onboarding-tour`.

## Impact

- **Frontend:**
  - `app/layout.tsx`, `app/globals.css`, `components/app/*`, `components/lending/tool-card.tsx`
  - the landing page and page headers
  - new `components/onboarding/*`
- **Backend:**
  - `convex/schema.ts` (`users.tourCompletedAt?`)
  - `convex/lib/views.ts` (`vMe.tourCompleted`)
  - a new mutation `users:completeTour` (tier `identity`)
- **Tests:**
  - the matrix policy entry
  - convex tests for `completeTour`
  - UI tests for the tour
  - the e2e sign-in helper dismisses the tour, and a new e2e test covers the tour
