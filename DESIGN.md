---
version: 1
name: LendLoop design system
source: getdesign@0.6.27 "airbnb" template (visual system only; adapted for LendLoop, no third-party branding)
description: A warm, generous neighbourhood marketplace on a clean white canvas. One accent colour carries primary actions; everything else is near-black ink on white with hairline borders, soft 8px/14px radii and a single soft shadow. Type is Noto Sans at modest weights.

colors:
  primary: "#d9154c"          # accent; 5.05:1 with white (template #ff385c was 3.5:1, failed AA)
  primary-hover: "#b80f40"
  primary-soft: "#fff0f3"     # tinted backgrounds (badges, highlights)
  ink: "#222222"              # headings and body text
  body: "#3f3f3f"
  muted: "#6a6a6a"            # secondary text (5.4:1 on white)
  hairline: "#dddddd"         # default 1px border
  hairline-soft: "#ebebeb"
  canvas: "#ffffff"
  surface-soft: "#f7f7f7"     # hover rows, footers, filter bands
  surface-strong: "#f2f2f2"   # icon-button fills
  error: "#c13515"            # validation text, destructive actions
  success: "#008a05"
  scrim: "rgba(0,0,0,0.5)"

typography:
  family: "Noto Sans (next/font, self-hosted), system-ui, sans-serif"
  display: { size: 28px, weight: 700, lineHeight: 1.25 }   # landing hero
  page-title: { size: 24px, weight: 600, lineHeight: 1.25 }
  section-title: { size: 18px, weight: 600, lineHeight: 1.3 }
  title: { size: 16px, weight: 600, lineHeight: 1.25 }     # card titles
  body: { size: 16px, weight: 400, lineHeight: 1.5 }
  body-sm: { size: 14px, weight: 400, lineHeight: 1.43 }   # card meta, table cells
  caption: { size: 13px, weight: 500, lineHeight: 1.3 }
  badge: { size: 12px, weight: 600, lineHeight: 1.2 }

rounded: { sm: 8px, md: 14px, lg: 20px, full: 9999px }
spacing: { xs: 4px, sm: 8px, md: 12px, base: 16px, lg: 24px, xl: 32px, xxl: 48px, section: 64px }
shadow:
  card-hover: "0 0 0 1px rgba(0,0,0,0.02), 0 2px 6px rgba(0,0,0,0.04), 0 4px 8px rgba(0,0,0,0.1)"
---

## Overview

LendLoop is a place where neighbours lend each other things, so the interface should feel friendly, calm and trustworthy, never like an enterprise console. The system is:

- **White canvas, ink text.** Pages are about 90% white and `ink`. The accent appears only on primary actions, the active nav underline, unread counts and the brand mark.
- **Soft shapes.** Buttons and inputs use 8px corners (`rounded.sm`), cards 14px (`rounded.md`), and badges and chips are pills (`rounded.full`). There are no hard corners on interactive elements.
- **One elevation.** Surfaces are flat with a 1px `hairline` border. The single `card-hover` shadow appears on card hover, menus, dialogs and the tour card.
- **Modest type.** Noto Sans at 400–700. Page titles are 24px/600; hierarchy comes from spacing and grouping rather than heavy weights.

## Colour use

| Token | Use |
|---|---|
| `primary` | Primary buttons ("Request", "List a tool", "Send request"), active nav underline, focus ring, brand mark |
| `primary-hover` | Hover and pressed states of primary buttons |
| `primary-soft` | Background of the Trusted Lender badge and the highlighted tour target |
| `ink` / `body` / `muted` | Headings / running text / secondary meta ("Owner: Lee", dates) |
| `hairline` | Card, input and table borders; header bottom rule |
| `surface-soft` | Card footers, hover rows, filter bands |
| `error` | Validation messages and destructive actions (never the accent) |

Status is never shown by colour alone: badges always carry a word ("Overdue", "Pending").

## Layout

- **Content column:** `max-w-6xl` (1152px), centred, with 16px gutters on mobile and 24px from `sm` up. The header and page content share the same column, so headings line up with the logo.
- **Page header:** title (24px/600), an optional one-line description in `muted`, and actions on the right. Then 24px to the content.
- **Grids:** cards sit 16px apart; 1 column on mobile, 2 from `sm`, 3 from `lg`.

## Components

- **App header:** 64px, white, hairline bottom rule. The brand mark and name are on the left, with the active neighbourhood as a muted label. On the right: the neighbourhood switcher, the help ("Take the tour") button and the account menu.
- **Main nav:** below the header. Each item has an icon and a label in 14px/500. Inactive items are `muted`; the active item is `ink` with a 2px `primary` underline. Admin pages (Dashboard, Admin, Members, Audit) follow a vertical divider as a separate group. On mobile the nav scrolls horizontally.
- **Buttons:** primary is accent-filled with white text (36px, 8px radius). Secondary is white with a hairline border and ink text. Ghost is text only, with a `surface-soft` hover. Destructive is `error` text on a light tint.
- **Tool card:** a 14px-radius hairline card. A 40px rounded category icon tile sits next to the title and badges, then meta in `muted` and the description in `body`. The footer band (`surface-soft`) holds actions. Hovering applies `card-hover`.
- **Badges:** pills in 12px/600. Availability is neutral; "Overdue" uses `error`; Trusted Lender is ★ on `primary-soft` with accent text.
- **Inputs:** 40px, 8px radius, hairline border. On focus the border turns ink with an accent ring.
- **Empty states:** a centred icon, a title, a one-line hint and the next action (for example, "List a tool").
- **Onboarding tour:** a 50% `scrim` with a cut-out around the highlighted element, plus a white 14px card with `card-hover` showing the step title, text, "Step n of m", and Back / Next / Skip.

## Accessibility

- Text contrast is at least 4.5:1 (the accent was darkened from the template for this reason).
- Every interactive element has a visible focus ring.
- Touch targets are at least 36px, and 40px or more on mobile nav items.
- Motion is limited to 150ms colour and shadow transitions and respects `prefers-reduced-motion`.
