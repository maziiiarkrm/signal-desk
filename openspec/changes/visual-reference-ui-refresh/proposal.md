## Why

The current workspace uses a light canvas with a bright lime surround and mixed component treatments, while the supplied reference uses a cohesive, dark analytics surface with restrained lime accents, rounded controls, and larger cards. A consistent visual system will make the existing research workflows feel more focused without changing what the app does.

## What Changes

- Apply the reference's dark graphite surfaces, off-white typography, muted secondary text, lime accent, and limited violet highlights across the existing app.
- Restyle the application shell, navigation, page headers, cards, forms, tables, badges, and empty/loading/error states with consistent rounded shapes and spacing.
- Make the shell and content layouts responsive and preserve keyboard focus, readable contrast, and existing interactions.
- Preserve all current sections, routes, labels, data flows, and product behavior. This is a presentation-only refactor.

## Capabilities

### New Capabilities

- `visual-design-system`: a consistent responsive visual language and component treatment for the existing research workspace.

### Modified Capabilities

None. Product behaviors, routes, and section capabilities are unchanged.

## Impact

- Frontend shell and navigation: `apps/web/src/app/layout.tsx`, `apps/web/src/components/app-sidebar.tsx`.
- Frontend design tokens and component styles: `apps/web/src/app/globals.css` and existing page components.
- No API, database, provider, or route changes; no new runtime dependencies.
