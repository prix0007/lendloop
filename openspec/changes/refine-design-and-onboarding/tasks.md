# Tasks

## 1. Design system
- [x] 1.1 Add `DESIGN.md` (derived from getdesign `airbnb`, LendLoop accent `#d9154c`, Noto Sans). Verify: it documents tokens, type, components and the accessibility deviation.
- [x] 1.2 Load Noto Sans with `next/font` and fix the self-referencing `--font-sans`; map the tokens onto the shadcn variables, radii and the single shadow tier. Verify: pages render in Noto Sans, typecheck passes.

## 2. UX refinements
- [x] 2.1 App shell: icons, active underline, separated admin group, help button, `data-tour` anchors (accessible names unchanged). Verify: UI tests and e2e nav selectors pass.
- [x] 2.2 Shared `PageHeader` used by every neighbourhood page and the platform page. Verify: aligned headings in screenshots.
- [x] 2.3 Tool card (category icon, quieter Trusted Lender badge), landing hero with "how it works" and human category labels, polished empty states. Verify: UI tests pass.

## 3. Onboarding tour
- [x] 3.1 Backend: `users.tourCompletedAt?`, `vMe.tourCompleted`, `users:completeTour` (identity, idempotent), matrix policy entry, convex tests. Verify: tests pass.
- [x] 3.2 `components/onboarding/tour.tsx`: auto-start on first visit, steps by role, highlight, keyboard and screen-reader support, replay from help. Verify: UI tests pass.
- [x] 3.3 e2e: the sign-in helper dismisses a first-run tour; new `onboarding.spec.ts` replays the tour and steps through it. Verify: the full Playwright suite passes.

## 5. Follow-up refinements
- [x] 5.1 Incoming nav cue: `loans:incomingPendingCount` (member, index `by_tenant_owner_status`, capped at 100), shared `CountBadge` with "99+", convex and UI tests. Verify: tests pass.
- [x] 5.2 Join page redesign (branded shell, invite-link paste, how-it-works) and a public neighbourhood page with a way in. Verify: UI tests pass and screenshots reviewed.

## 4. Gate
- [x] 4.1 `openspec validate --strict`, the gate (`typecheck`, `lint`, `check:contracts`, `test`), Playwright, before and after screenshots. Verify: all pass.
