## 1. Lookup consolidation

- [x] 1.1 Add Trader/Wallet mode selector to the canonical `/discover` page.
- [x] 1.2 Keep FOMO/Pump.fun selection in Trader mode and add Solana/Robinhood Chain selection in Wallet mode.
- [x] 1.3 Preserve mode-specific validation, CSRF, provider error/empty states, and existing wallet detail routing.
- [x] 1.4 Redirect `/wallets` to `/discover?mode=wallet` and preserve `/wallets/:address` detail pages.

## 2. Retire pages and promote Alerts

- [x] 2.1 Remove Trade History and Positions & PnL from navigation; redirect `/trades` and `/positions` to `/discover`.
- [x] 2.2 Add an Alerts navigation item and `/alerts` route using existing alert list/read behavior.
- [x] 2.3 Redirect `/feed` to `/alerts` and update dashboard/header links to Alerts.
- [x] 2.4 Preserve backend trade/position APIs and all unmentioned application sections.

## 3. Verification

- [x] 3.1 Add frontend tests for mode controls, mode changes, validation/routing, and preserved navigation destinations.
- [x] 3.2 Add frontend tests for Alerts route/API use and legacy redirects.
- [x] 3.3 Run frontend typecheck, lint, tests, and production build.
