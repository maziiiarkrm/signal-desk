## Context

The current frontend has one shared `globals.css`, a vertical `AppSidebar`, and two page shells (`page.tsx` and `ResearchWorkspace`) that each render local topbars. Most pages share card/form components through those shells. The reference image is a dark fitness analytics dashboard with a graphite canvas, a centered rounded tab bar, high-radius cards, off-white type, and a bright lime accent.

## Goals / Non-Goals

**Goals:**
- Bring the shared shell and existing views into a cohesive dark analytics visual system inspired by the reference.
- Preserve all existing routes, section labels, data, API calls, and interactions.
- Improve responsive layout, keyboard visibility, and consistent form/card styling.

**Non-Goals:**
- Add, remove, rename, or reorder product sections or routes.
- Change API behavior, data models, provider logic, or displayed business content.
- Add a theme switch, external font dependency, or animation library.

## Decisions

- **Use CSS tokens rather than page-specific rewrites.** Replace the light/lime canvas and pastel surfaces with dark graphite tokens, off-white text, muted gray labels, lime primary/positive accents, and restrained violet chart accents. Reusing tokens keeps existing pages visually consistent.
- **Move the existing navigation into a horizontal top shell.** Retain every current `AppSidebar` item and route, including Settings and Live Feed; do not add/remove sections. At narrow widths, keep the same links in a horizontally scrollable nav rather than hiding them.
- **Consolidate utility actions in the shared shell.** Search continues to lead to Discover; notifications continue to lead to Feed; the account/settings action continues to lead to Settings. Hide duplicate per-page topbars after these actions are represented globally; page headings remain in their current views.
- **Keep content/data components intact.** Restyle `.panel`, metric cards, tabs, forms, badges, and status/empty states without changing their data or submission behavior. Preserve green/negative/unknown distinctions, with unknown data remaining neutral.
- **Use local/system fonts.** Retain the existing Inter/system stack with updated size/weight/line-height tokens; do not depend on a remote font fetch.
- **Respect accessibility in the visual layer.** Keep semantic links/buttons and accessible names, add visible `:focus-visible` rings, maintain readable contrast, and honor `prefers-reduced-motion` for decorative animation.

## Risks / Trade-offs

- [A horizontal header has less room than the existing sidebar] → Use a scrollable navigation strip at tablet/mobile widths and retain all links.
- [Existing CSS contains hard-coded light colors] → Audit status pills, tabs, inputs, and avatar surfaces in addition to changing root tokens; verify loading/error/empty states.
- [Styling-only edits can accidentally change interaction behavior] → Keep component state, event handlers, endpoints, and route destinations unchanged; add navigation and core rendering tests.

## Migration Plan

- Update the shared tokens and shell first, then adapt the Dashboard and `ResearchWorkspace` local headers to the global shell.
- Restyle existing view components and responsive rules without changing their props or API contracts.
- Roll back by reverting the CSS/shell component changes; no database or data migration is required.

## Open Questions

- None for the requested visual scope. Any behavior or section change should be proposed separately.
