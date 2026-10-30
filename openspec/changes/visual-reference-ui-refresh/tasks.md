## 1. Shared shell and design tokens

- [x] 1.1 Replace the light/lime canvas tokens with the reference's dark graphite palette, off-white text, lime accent, and restrained violet highlights.
- [x] 1.2 Convert the existing sidebar into a responsive horizontal top navigation while preserving every current label and route.
- [x] 1.3 Move shared search/notification/account actions into the shell and remove duplicate per-page topbars without changing their destinations.

## 2. Existing components and views

- [x] 2.1 Restyle shared panels, metric cards, tables, tabs, forms, buttons, badges, and status/empty/error/loading states.
- [x] 2.2 Apply the system to Dashboard and `ResearchWorkspace` content, including the new Watchlist Catalog, without changing copy/data behavior.
- [x] 2.3 Add responsive rules, visible focus styling, and reduced-motion handling.

## 3. Verification

- [x] 3.1 Add/adjust frontend tests to verify existing navigation destinations and core page content remain present.
- [x] 3.2 Run frontend typecheck, lint, tests, and production build; fix regressions caused by the visual refactor.
